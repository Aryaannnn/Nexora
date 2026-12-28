import { randomUUID } from 'node:crypto';
import conversationSchema from '@assistant/contracts/schemas/conversation.schema.json' with { type: 'json' };
import messageSchema from '@assistant/contracts/schemas/message.schema.json' with { type: 'json' };
import type { ChatReply, ChatTurn } from '@assistant/contracts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChatService, type AskAi } from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { AppError } from '../src/shared/app-error.js';
import { buildApp, noAccounts } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

// In these tests a person's token is simply their ID. Real logins have their own tests.
const ada = 'a'.repeat(24);
const eve = 'e'.repeat(24);
const auth = {
  ...noAccounts,
  authenticate: async (id: string) => ({
    id,
    email: `${id}@example.com`,
    createdAt: new Date().toISOString(),
  }),
};

const ajv = new Ajv2020({
  formats: {
    uuid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    'date-time': (value: string) => !Number.isNaN(Date.parse(value)),
  },
});
const isConversation = ajv.compile(conversationSchema);
const isMessage = ajv.compile(messageSchema);

const says = (content: string): ChatReply => ({ content, isCutOff: false });
const aiIsClosed = () => new AppError(503, 'AI_UNAVAILABLE', 'The AI is not running.');

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;
const askAi = vi.fn<AskAi>();

beforeAll(async () => {
  database = await connectTestDatabase('chat');
});
beforeEach(async () => {
  await database.clear();
  askAi.mockReset().mockResolvedValue(says('Hello, I am Nexora.'));
  const chat = createChatService(
    createConversationsRepository(database.db),
    createMessagesRepository(database.db),
    askAi,
  );
  app = buildApp({ auth, chat });
});
afterAll(() => database?.close());

type Method = 'get' | 'post' | 'patch' | 'delete';
const as = (user: string, method: Method, path = '') => {
  const address = `/api/v1/conversations${path}`;
  return request(app)[method](address).set('authorization', `Bearer ${user}`);
};

async function newChat(user = ada): Promise<string> {
  const response = await as(user, 'post').expect(201);
  return response.body.id as string;
}
const send = (chat: string, content: string, id: string = randomUUID(), user = ada) =>
  as(user, 'post', `/${chat}/messages`).send({ id, content });
const texts = async (chat: string) => {
  const response = await as(ada, 'get', `/${chat}/messages`).expect(200);
  return (response.body as { content: string }[]).map(({ content }) => content);
};
const countAll = async () => ({
  conversations: await database.db.collection('conversations').countDocuments(),
  messages: await database.db.collection('messages').countDocuments(),
});

/** An AI that answers only when the test says so. */
function slowAi() {
  let finish!: (reply: ChatReply) => void;
  const started = new Promise<void>((resolve) => {
    askAi.mockImplementationOnce(() => {
      resolve();
      return new Promise((done) => (finish = done));
    });
  });
  return { started, finish: (reply: ChatReply) => finish(reply) };
}

describe('conversations', () => {
  it('can be created, listed, opened, renamed and deleted', async () => {
    const created = await as(ada, 'post').expect(201);
    expect(isConversation(created.body), ajv.errorsText(isConversation.errors)).toBe(
      true,
    );
    expect(created.headers['cache-control']).toBe('no-store');
    const id = created.body.id as string;

    await as(ada, 'patch', `/${id}`).send({ title: '  Travel plans ' }).expect(200);
    const opened = await as(ada, 'get', `/${id}`).expect(200);
    expect(opened.body).toMatchObject({ title: 'Travel plans', isAnswering: false });
    expect((await as(ada, 'get').expect(200)).body).toEqual([opened.body]);

    await send(id, 'Hi').expect(201);
    await as(ada, 'delete', `/${id}`).expect(204);
    await as(ada, 'get', `/${id}`).expect(404);
    expect(await countAll()).toEqual({ conversations: 0, messages: 0 });
  });

  it('lists the most recently used one first', async () => {
    const [older, newer] = [await newChat(), await newChat()];
    await send(older, 'Hi').expect(201);
    const { body } = await as(ada, 'get').expect(200);
    expect((body as { id: string }[]).map(({ id }) => id)).toEqual([older, newer]);
  });

  it.each([
    [{}],
    [{ title: '   ' }],
    [{ title: 'x'.repeat(81) }],
    [{ title: { $gt: '' } }],
  ])('refuses the title %j', async (body) => {
    const id = await newChat();
    const response = await as(ada, 'patch', `/${id}`).send(body).expect(400);
    expect(response.body.code).toBe('INVALID_INPUT');
  });

  it('needs a login', async () => {
    const response = await request(app).get('/api/v1/conversations').expect(401);
    expect(response.body.code).toBe('NOT_LOGGED_IN');
  });
});

describe("another person's chat", () => {
  const addresses: [Method, string, object?][] = [
    ['get', ''],
    ['patch', '', { title: 'Mine now' }],
    ['delete', ''],
    ['get', '/messages'],
    ['post', '/messages', { id: randomUUID(), content: 'Hi' }],
  ];

  it.each(addresses)('cannot be reached with %s %s', async (method, path, body) => {
    const chat = await newChat(ada);
    await send(chat, 'My secret plan').expect(201);
    askAi.mockClear();

    const theirs = await as(eve, method, `/${chat}${path}`).send(body).expect(404);
    // The same answer as for a chat that never existed.
    const missing = await as(eve, method, `/${randomUUID()}${path}`).send(body);
    expect({ ...theirs.body, requestId: '' }).toEqual({ ...missing.body, requestId: '' });

    expect(askAi).not.toHaveBeenCalled();
    expect(await texts(chat)).toEqual(['My secret plan', 'Hello, I am Nexora.']);
    const mine = await as(ada, 'get', `/${chat}`).expect(200);
    expect(mine.body.title).toBe('My secret plan');
  });

  it('is not in the list', async () => {
    await newChat(ada);
    expect((await as(eve, 'get').expect(200)).body).toEqual([]);
  });

  it('is not revealed by reusing the ID of a message', async () => {
    const id = randomUUID();
    await send(await newChat(ada), 'My secret plan', id).expect(201);

    const response = await send(await newChat(eve), 'Hi', id, eve).expect(409);

    expect(response.text).not.toContain('secret');
    expect(response.text).not.toContain('Nexora');
  });
});

describe('sending a message', () => {
  it('saves the question and the answer, and names the chat', async () => {
    const chat = await newChat();
    const response = await send(chat, 'What is\n  your name?').expect(201);

    expect(isMessage(response.body), ajv.errorsText(isMessage.errors)).toBe(true);
    expect(response.body).toMatchObject({
      role: 'assistant',
      content: 'Hello, I am Nexora.',
    });
    const saved = await as(ada, 'get', `/${chat}/messages`).expect(200);
    expect(saved.body).toHaveLength(2);
    expect(saved.body[1]).toEqual(response.body);
    const { body } = await as(ada, 'get', `/${chat}`);
    expect(body).toMatchObject({ title: 'What is your name?', isAnswering: false });
  });

  it('gives the AI the whole chat so far, in order', async () => {
    const chat = await newChat();
    await send(chat, 'First').expect(201);
    await send(chat, 'Second').expect(201);

    const turns: ChatTurn[] = [
      { role: 'user', content: 'First' },
      { role: 'assistant', content: 'Hello, I am Nexora.' },
      { role: 'user', content: 'Second' },
    ];
    expect(askAi).toHaveBeenLastCalledWith(turns, expect.stringMatching(/^[\w-]{36}$/));
  });

  it('keeps a title that the person chose, and shortens a long first message', async () => {
    const chosen = await newChat();
    await as(ada, 'patch', `/${chosen}`).send({ title: 'Chosen' });
    await send(chosen, 'Hi').expect(201);
    expect((await as(ada, 'get', `/${chosen}`)).body.title).toBe('Chosen');

    const long = await newChat();
    await send(long, '🙂'.repeat(200)).expect(201);
    expect((await as(ada, 'get', `/${long}`)).body.title).toBe(`${'🙂'.repeat(50)}…`);
  });

  it.each([
    ['no text', { id: randomUUID() }],
    ['only spaces', { id: randomUUID(), content: '  \n ' }],
    ['too much text', { id: randomUUID(), content: 'x'.repeat(8001) }],
    ['no ID', { content: 'Hi' }],
    ['an ID that is a query', { id: { $ne: null }, content: 'Hi' }],
  ])('refuses %s', async (_name, body) => {
    const chat = await newChat();
    await as(ada, 'post', `/${chat}/messages`).send(body).expect(400);
    expect(await texts(chat)).toEqual([]);
    expect(askAi).not.toHaveBeenCalled();
  });
});

describe('when the AI fails', () => {
  it('keeps the message, and a retry answers it without a duplicate', async () => {
    const chat = await newChat();
    const id = randomUUID();
    askAi.mockRejectedValueOnce(aiIsClosed());

    const failed = await send(chat, 'Are you there?', id).expect(503);
    expect(failed.body.code).toBe('AI_UNAVAILABLE');
    expect(await texts(chat)).toEqual(['Are you there?']);
    expect((await as(ada, 'get', `/${chat}`)).body.isAnswering).toBe(false);

    await send(chat, 'Are you there?', id).expect(201);
    expect(await texts(chat)).toEqual(['Are you there?', 'Hello, I am Nexora.']);
    expect(askAi.mock.lastCall?.[0]).toHaveLength(1);
  });

  it('returns the saved answer if only the connection to the browser broke', async () => {
    const chat = await newChat();
    const id = randomUUID();
    const first = await send(chat, 'Hi', id).expect(201);
    const again = await send(chat, 'Hi', id).expect(201);
    expect(again.body).toEqual(first.body);
    expect(askAi).toHaveBeenCalledTimes(1);
  });

  it('does not answer an old message at the end of the chat', async () => {
    const chat = await newChat();
    const id = randomUUID();
    askAi.mockRejectedValueOnce(aiIsClosed());
    await send(chat, 'First', id).expect(503);
    await send(chat, 'Second').expect(201);

    const response = await send(chat, 'First', id).expect(409);
    expect(response.body.code).toBe('MESSAGE_EXISTS');
    expect(await texts(chat)).toEqual(['First', 'Second', 'Hello, I am Nexora.']);
  });
});

describe('one answer at a time', () => {
  it('refuses a second message in the same chat, but not in another', async () => {
    const [chat, other] = [await newChat(), await newChat()];
    const ai = slowAi();
    const first = send(chat, 'First').then((response) => response);
    await ai.started;

    expect((await as(ada, 'get', `/${chat}`)).body.isAnswering).toBe(true);
    const second = await send(chat, 'Second').expect(409);
    expect(second.body.code).toBe('ALREADY_ANSWERING');
    await send(other, 'Hi').expect(201);

    ai.finish(says('Done'));
    expect((await first).status).toBe(201);
    expect(await texts(chat)).toEqual(['First', 'Done']);
    await send(chat, 'Second').expect(201);
  });

  it('lets only one through when two arrive together', async () => {
    const chat = await newChat();
    askAi.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return says('Done');
    });
    const answers = await Promise.all([send(chat, 'One'), send(chat, 'Two')]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await texts(chat)).toHaveLength(2);
  });

  it('works again if the API stopped in the middle of an answer', async () => {
    const chat = await newChat();
    const until = new Date(Date.now() - 1000);
    await database.db
      .collection('conversations')
      .updateMany({}, { $set: { answer: { id: 'from-before', until } } });
    await send(chat, 'Hi').expect(201);
  });

  it('leaves nothing behind when the chat is deleted meanwhile', async () => {
    const chat = await newChat();
    const ai = slowAi();
    const answer = send(chat, 'Hi').then((response) => response);
    await ai.started;
    await as(ada, 'delete', `/${chat}`).expect(204);
    ai.finish(says('Too late'));
    await answer;
    expect(await countAll()).toEqual({ conversations: 0, messages: 0 });
  });
});
