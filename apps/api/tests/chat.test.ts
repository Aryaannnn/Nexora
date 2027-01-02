import { randomUUID } from 'node:crypto';
import reminderSchema from '@assistant/contracts/schemas/reminder.schema.json' with { type: 'json' };
import conversationSchema from '@assistant/contracts/schemas/conversation.schema.json' with { type: 'json' };
import messageSchema from '@assistant/contracts/schemas/message.schema.json' with { type: 'json' };
import emailSchema from '@assistant/contracts/schemas/email-draft.schema.json' with { type: 'json' };
import sourceSchema from '@assistant/contracts/schemas/source.schema.json' with { type: 'json' };
import receiptContract from '@assistant/contracts/schemas/receipt.schema.json' with { type: 'json' };
import planSchema from '@assistant/contracts/schemas/study-plan.schema.json' with { type: 'json' };
import toolSchema from '@assistant/contracts/schemas/tool-use.schema.json' with { type: 'json' };
import type { ChatTurn } from '@assistant/contracts';
import memoryCardSchema from '@assistant/contracts/schemas/memory-card.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChatService, type AskAi } from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { AppError } from '../src/shared/app-error.js';
import {
  ada,
  createClient,
  eve,
  eventsOf,
  remoteControlledAi,
  says,
  timeZone,
  tokenIsUserId,
  type Method,
} from './chat-helpers.js';
import {
  buildApp,
  noLibrary,
  noPlans,
  noRecord,
  noTaskTools,
  noMemory,
} from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const ajv = new Ajv2020({
  formats: {
    uuid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    'date-time': (value: string) => !Number.isNaN(Date.parse(value)),
  },
});
const isConversation = ajv.compile(conversationSchema);
ajv.addSchema(reminderSchema, 'reminder.schema.json');
ajv.addSchema(emailSchema, 'email-draft.schema.json');
ajv.addSchema(planSchema, 'study-plan.schema.json');
ajv.addSchema(memoryCardSchema, 'memory-card.schema.json');
ajv.addSchema(toolSchema, 'tool-use.schema.json');
ajv.addSchema(sourceSchema, 'source.schema.json');
ajv.addSchema(receiptContract, 'receipt.schema.json');
const isMessage = ajv.compile(messageSchema);

const HELLO = 'Hello, I am Nexora.';
const aiIsClosed = () => new AppError(503, 'AI_UNAVAILABLE', 'The AI is not running.');

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;
const askAi = vi.fn<AskAi>();

beforeAll(async () => {
  database = await connectTestDatabase('chat');
});
beforeEach(async () => {
  await database.clear();
  askAi.mockReset().mockImplementation(says('Hello, ', 'I am Nexora.'));
  const chat = createChatService(
    createConversationsRepository(database.db),
    createMessagesRepository(database.db),
    askAi,
    noTaskTools,
    noPlans,
    noLibrary,
    noRecord,
    noMemory,
  );
  app = buildApp({ auth: tokenIsUserId, chat });
});
afterAll(() => database?.close());

const { as, send, newChat, ask, messagesIn } = createClient(() => app);
const texts = async (chat: string) =>
  (await messagesIn(chat)).map(({ content }) => content);
const countAll = async () => ({
  conversations: await database.db.collection('conversations').countDocuments(),
  messages: await database.db.collection('messages').countDocuments(),
});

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

    await ask(id, 'Hi');
    await as(ada, 'delete', `/${id}`).expect(204);
    await as(ada, 'get', `/${id}`).expect(404);
    expect(await countAll()).toEqual({ conversations: 0, messages: 0 });
  });

  it('lists the most recently used one first', async () => {
    const [older, newer] = [await newChat(), await newChat()];
    await ask(older, 'Hi');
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
    ['post', '/stop'],
    ['post', '/messages', { id: randomUUID(), content: 'Hi', timeZone }],
    ['post', '/messages/QUESTION/edit', { content: 'Hi', timeZone }],
    ['post', '/messages/ANSWER/regenerate', { timeZone }],
  ];

  it.each(addresses)('cannot be reached with %s %s', async (method, path, body) => {
    const chat = await newChat(ada);
    await ask(chat, 'My secret plan');
    // Even someone who knows the right IDs gets nowhere.
    const [question, answer] = await messagesIn(chat);
    path = path.replace('QUESTION', question!.id).replace('ANSWER', answer!.id);
    askAi.mockClear();

    const theirs = await as(eve, method, `/${chat}${path}`).send(body).expect(404);
    // The same answer as for a chat that never existed.
    const missing = await as(eve, method, `/${randomUUID()}${path}`).send(body);
    expect({ ...theirs.body, requestId: '' }).toEqual({ ...missing.body, requestId: '' });

    expect(askAi).not.toHaveBeenCalled();
    expect(await texts(chat)).toEqual(['My secret plan', HELLO]);
    const mine = await as(ada, 'get', `/${chat}`).expect(200);
    expect(mine.body.title).toBe('My secret plan');
  });

  it('is not in the list', async () => {
    await newChat(ada);
    expect((await as(eve, 'get').expect(200)).body).toEqual([]);
  });

  it('is not revealed by reusing the ID of a message', async () => {
    const id = randomUUID();
    await ask(await newChat(ada), 'My secret plan', id);

    const response = await send(await newChat(eve), 'Hi', id, eve).expect(409);

    expect(response.text).not.toContain('secret');
    expect(response.text).not.toContain('Nexora');
  });
});

describe('sending a message', () => {
  it('remembers which questions were spoken, until they are edited', async () => {
    const chat = await newChat();
    const id = randomUUID();
    const spoken = { id, content: 'Why?', timeZone, isSpoken: true };
    await as(ada, 'post', `/${chat}/messages`).send(spoken).expect(200);
    await ask(chat, 'In detail, please.');
    const question = { role: 'user', content: 'Why?', isSpoken: true };
    const turns = () => askAi.mock.lastCall?.[0];
    expect(turns()).toEqual([
      question,
      { role: 'assistant', content: HELLO },
      { role: 'user', content: 'In detail, please.' },
    ]);
    // The browser does not need to know it.
    expect((await messagesIn(chat))[0]).not.toHaveProperty('isSpoken');

    const edit = { content: 'Why not?', timeZone };
    await as(ada, 'post', `/${chat}/messages/${id}/edit`).send(edit).expect(200);
    expect(turns()).toEqual([{ role: 'user', content: 'Why not?' }]);
    const wrong = { ...spoken, id: randomUUID(), isSpoken: 'yes' };
    await as(ada, 'post', `/${chat}/messages`).send(wrong).expect(400);
  });

  it('saves the question and the answer, and names the chat', async () => {
    const chat = await newChat();
    const answer = await ask(chat, 'What is\n  your name?');

    expect(isMessage(answer), ajv.errorsText(isMessage.errors)).toBe(true);
    expect(answer).toMatchObject({ role: 'assistant', content: HELLO });
    const saved = await messagesIn(chat);
    expect(saved).toHaveLength(2);
    expect(saved[1]).toEqual(answer);
    const { body } = await as(ada, 'get', `/${chat}`);
    expect(body).toMatchObject({ title: 'What is your name?', isAnswering: false });
  });

  it('gives the AI the whole chat so far, in order', async () => {
    const chat = await newChat();
    await ask(chat, 'First');
    await ask(chat, 'Second');

    const turns: ChatTurn[] = [
      { role: 'user', content: 'First' },
      { role: 'assistant', content: HELLO },
      { role: 'user', content: 'Second' },
    ];
    expect(askAi).toHaveBeenLastCalledWith(
      turns,
      expect.objectContaining({ requestId: expect.stringMatching(/^[\w-]{36}$/) }),
    );
  });

  it('keeps a title that the person chose, and shortens a long first message', async () => {
    const chosen = await newChat();
    await as(ada, 'patch', `/${chosen}`).send({ title: 'Chosen' });
    await ask(chosen, 'Hi');
    expect((await as(ada, 'get', `/${chosen}`)).body.title).toBe('Chosen');

    const long = await newChat();
    await ask(long, '🙂'.repeat(200));
    expect((await as(ada, 'get', `/${long}`)).body.title).toBe(`${'🙂'.repeat(50)}…`);
  });

  it.each([
    ['no text', { id: randomUUID(), timeZone }],
    ['only spaces', { id: randomUUID(), content: '  \n ', timeZone }],
    ['too much text', { id: randomUUID(), content: 'x'.repeat(8001), timeZone }],
    ['no ID', { content: 'Hi', timeZone }],
    ['an ID that is a query', { id: { $ne: null }, content: 'Hi', timeZone }],
    ['no time zone', { id: randomUUID(), content: 'Hi' }],
    ['a wrong time zone', { id: randomUUID(), content: 'Hi', timeZone: 'Mars/Base' }],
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

    const failed = await send(chat, 'Are you there?', id);
    expect(eventsOf(failed)).toEqual([
      { type: 'started' },
      { type: 'failed', code: 'AI_UNAVAILABLE', message: 'The AI is not running.' },
    ]);
    expect(await texts(chat)).toEqual(['Are you there?']);
    expect((await as(ada, 'get', `/${chat}`)).body.isAnswering).toBe(false);

    await ask(chat, 'Are you there?', id);
    expect(await texts(chat)).toEqual(['Are you there?', HELLO]);
    expect(askAi.mock.lastCall?.[0]).toHaveLength(1);
  });

  it('returns the saved answer if only the connection to the browser broke', async () => {
    const chat = await newChat();
    const id = randomUUID();
    const first = await ask(chat, 'Hi', id);
    const again = await ask(chat, 'Hi', id);
    expect(again).toEqual(first);
    expect(askAi).toHaveBeenCalledTimes(1);
  });

  it('does not answer an old message at the end of the chat', async () => {
    const chat = await newChat();
    const id = randomUUID();
    askAi.mockRejectedValueOnce(aiIsClosed());
    await send(chat, 'First', id);
    await ask(chat, 'Second');

    const response = await send(chat, 'First', id).expect(409);
    expect(response.body.code).toBe('MESSAGE_EXISTS');
    expect(await texts(chat)).toEqual(['First', 'Second', HELLO]);
  });
});

describe('one answer at a time', () => {
  it('refuses a second message in the same chat, but not in another', async () => {
    const [chat, other] = [await newChat(), await newChat()];
    const remote = remoteControlledAi();
    askAi.mockImplementationOnce(remote.ai);
    const first = ask(chat, 'First');
    await remote.started;

    expect((await as(ada, 'get', `/${chat}`)).body.isAnswering).toBe(true);
    const second = await send(chat, 'Second').expect(409);
    expect(second.body.code).toBe('ALREADY_ANSWERING');
    await ask(other, 'Hi');

    remote.write('Done');
    remote.finish();
    await first;
    expect(await texts(chat)).toEqual(['First', 'Done']);
    await ask(chat, 'Second');
  });

  it('lets only one through when two arrive together', async () => {
    const chat = await newChat();
    askAi.mockImplementation(async (...question) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return says('Done')(...question);
    });
    const answers = await Promise.all([send(chat, 'One'), send(chat, 'Two')]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await texts(chat)).toHaveLength(2);
  });

  it('works again if the API stopped in the middle of an answer', async () => {
    const chat = await newChat();
    const until = new Date(Date.now() - 1000);
    await database.db
      .collection('conversations')
      .updateMany({}, { $set: { answer: { id: 'from-before', until } } });
    await ask(chat, 'Hi');
  });

  it('leaves nothing behind when the chat is deleted meanwhile', async () => {
    const chat = await newChat();
    const remote = remoteControlledAi();
    askAi.mockImplementationOnce(remote.ai);
    const answer = send(chat, 'Hi').then((response) => response);
    await remote.started;
    remote.write('Once');
    await as(ada, 'delete', `/${chat}`).expect(204);
    await answer;
    expect(await countAll()).toEqual({ conversations: 0, messages: 0 });
  });
});
