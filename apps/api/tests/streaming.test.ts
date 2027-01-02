import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import reminderSchema from '@assistant/contracts/schemas/reminder.schema.json' with { type: 'json' };
import memoryCardSchema from '@assistant/contracts/schemas/memory-card.schema.json' with { type: 'json' };
import type { AddressInfo } from 'node:net';
import answerEventSchema from '@assistant/contracts/schemas/answer-event.schema.json' with { type: 'json' };
import messageSchema from '@assistant/contracts/schemas/message.schema.json' with { type: 'json' };
import emailSchema from '@assistant/contracts/schemas/email-draft.schema.json' with { type: 'json' };
import sourceSchema from '@assistant/contracts/schemas/source.schema.json' with { type: 'json' };
import receiptContract from '@assistant/contracts/schemas/receipt.schema.json' with { type: 'json' };
import planSchema from '@assistant/contracts/schemas/study-plan.schema.json' with { type: 'json' };
import toolSchema from '@assistant/contracts/schemas/tool-use.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import express, { type Express } from 'express';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createChatService,
  type AskAi,
  type ChatService,
} from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { AppError } from '../src/shared/app-error.js';
import { createEventStream } from '../src/shared/event-stream.js';
import {
  ada,
  createClient,
  eve,
  parseEvents,
  remoteControlledAi,
  timeZone,
  says,
  tokenIsUserId,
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

const isAnswerEvent = new Ajv2020({
  schemas: {
    'reminder.schema.json': reminderSchema,
    'message.schema.json': messageSchema,
    'tool-use.schema.json': toolSchema,
    'source.schema.json': sourceSchema,
    'receipt.schema.json': receiptContract,
    'memory-card.schema.json': memoryCardSchema,
    'email-draft.schema.json': emailSchema,
    'study-plan.schema.json': planSchema,
  },
  formats: { uuid: true, 'date-time': true },
}).compile(answerEventSchema);

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let chats: ChatService;
let app: Express;
let server: Server | undefined;
const askAi = vi.fn<AskAi>();
const { as, newChat, ask, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('streaming');
});
beforeEach(async () => {
  await database.clear();
  askAi.mockReset();
  chats = createChatService(
    createConversationsRepository(database.db),
    createMessagesRepository(database.db),
    askAi,
    noTaskTools,
    noPlans,
    noLibrary,
    noRecord,
    noMemory,
  );
  app = buildApp({ auth: tokenIsUserId, chat: chats });
});
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});
afterAll(() => database?.close());

const isAnswering = async (chat: string) =>
  (await as(ada, 'get', `/${chat}`).expect(200)).body.isAnswering as boolean;

/** Sends a message over a real connection, like a browser, and reads along. */
async function openAnswer(chat: string, id: string = randomUUID()) {
  const remote = remoteControlledAi();
  askAi.mockImplementationOnce(remote.ai);
  server ??= app.listen(0, '127.0.0.1');
  if (!server.listening)
    await new Promise((resolve) => server!.once('listening', resolve));
  const { port } = server.address() as AddressInfo;

  const tab = new AbortController();
  const url = `http://127.0.0.1:${port}/api/v1/conversations/${chat}/messages`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${ada}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id, content: 'Tell me a story', timeZone }),
    signal: tab.signal,
  });

  let received = '';
  const ended = (async () => {
    for await (const piece of response.body!.pipeThrough(new TextDecoderStream())) {
      received += piece;
    }
  })().catch(() => undefined); // Closing the tab breaks the connection.
  await remote.started;

  return {
    ...remote,
    id,
    ended,
    events: () => parseEvents(received),
    closeTab: () => tab.abort(),
  };
}

describe('streaming an answer', () => {
  it('delivers each piece in order, while the rest is still being written', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    await vi.waitFor(() => expect(answer.events()).toEqual([{ type: 'started' }]));

    answer.write('Once');
    await vi.waitFor(() => expect(answer.events()).toHaveLength(2));
    answer.write(' upon\n\n');
    answer.write('a time');
    answer.finish();
    await answer.ended;

    const saved = (await messagesIn(chat))[1];
    expect(answer.events()).toEqual([
      { type: 'started' },
      { type: 'text', text: 'Once' },
      { type: 'text', text: ' upon\n\n' },
      { type: 'text', text: 'a time' },
      { type: 'done', message: saved },
    ]);
    expect(saved).toMatchObject({ content: 'Once upon\n\na time', isStopped: false });
    for (const event of answer.events()) expect(isAnswerEvent(event)).toBe(true);
  });

  it('continues and is saved when the page is refreshed or closed', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    answer.write('Once');
    await vi.waitFor(() => expect(answer.events()).toHaveLength(2));

    answer.closeTab();
    await answer.ended;
    answer.write(' upon a time');
    expect(await isAnswering(chat)).toBe(true);
    answer.finish();

    await vi.waitFor(async () => expect(await isAnswering(chat)).toBe(false));
    expect((await messagesIn(chat))[1]).toMatchObject({
      content: 'Once upon a time',
      isStopped: false,
    });
  });

  it('drops the unfinished text after a failure halfway, and can be retried', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    answer.write('Once upon');
    answer.fail(new AppError(502, 'AI_FAILED', 'The AI could not answer.'));
    await answer.ended;

    expect(answer.events().at(-1)).toEqual({
      type: 'failed',
      code: 'AI_FAILED',
      message: 'The AI could not answer.',
    });
    expect(await messagesIn(chat)).toHaveLength(1);

    askAi.mockImplementationOnce(says('A new', ' story'));
    await ask(chat, 'Tell me a story', answer.id);
    const contents = (await messagesIn(chat)).map(({ content }) => content);
    expect(contents).toEqual(['Tell me a story', 'A new story']);
  });

  it('hides the details of an unexpected error', async () => {
    const answer = await openAnswer(await newChat());
    answer.fail(new Error('password is hunter2'));
    await answer.ended;
    expect(answer.events().at(-1)).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(JSON.stringify(answer.events())).not.toContain('hunter2');
  });
});

describe('stopping an answer', () => {
  it('ends the work, saves the text so far, and frees the chat', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    answer.write('Once upon ');

    await as(ada, 'post', `/${chat}/stop`).expect(204);

    // The signal is what closes the request to the AI service.
    expect(askAi.mock.lastCall?.[1].stopped.aborted).toBe(true);
    const saved = (await messagesIn(chat))[1];
    expect(saved).toMatchObject({ content: 'Once upon', isStopped: true });
    await answer.ended;
    expect(answer.events().at(-1)).toEqual({ type: 'done', message: saved });

    askAi.mockImplementationOnce(says('Sure.'));
    await ask(chat, 'Go on');
    expect(askAi.mock.lastCall?.[0]).toHaveLength(3); // The AI sees the stopped answer.
  });

  it('works from another tab, after a refresh', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    answer.write('Once');
    answer.closeTab();
    await answer.ended;
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    expect((await messagesIn(chat))[1]).toMatchObject({ isStopped: true });
  });

  it('saves no empty answer when nothing was written yet', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    await answer.ended;

    expect(answer.events().at(-1)).toMatchObject({ type: 'failed', code: 'STOPPED' });
    expect(await messagesIn(chat)).toHaveLength(1);
    askAi.mockImplementationOnce(says('Hello'));
    await ask(chat, 'Tell me a story', answer.id); // The same message, another try.
    expect(await messagesIn(chat)).toHaveLength(2);
  });

  it('is not possible for another person', async () => {
    const chat = await newChat();
    const answer = await openAnswer(chat);
    answer.write('Once');

    const refused = await as(eve, 'post', `/${chat}/stop`).expect(404);
    expect(refused.body.code).toBe('CHAT_NOT_FOUND');
    expect(await isAnswering(chat)).toBe(true);

    answer.write(' upon');
    answer.finish();
    await answer.ended;
    expect((await messagesIn(chat))[1]).toMatchObject({
      content: 'Once upon',
      isStopped: false,
    });
  });

  it('changes nothing when no answer is being written', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(says('Done.'));
    await ask(chat, 'Hi');
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    expect((await messagesIn(chat))[1]).toMatchObject({ isStopped: false });
  });

  it('happens to all answers when the API shuts down', async () => {
    const [first, second] = [await newChat(), await newChat()];
    for (const chat of [first, second]) (await openAnswer(chat)).write('Once');
    await chats.stopAll();
    for (const chat of [first, second]) {
      expect((await messagesIn(chat))[1]).toMatchObject({ isStopped: true });
      expect(await isAnswering(chat)).toBe(false);
    }
  });

  it('knows that messages from before this feature were not stopped', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(says('Old answer'));
    await ask(chat, 'Hi');
    await database.db
      .collection('messages')
      .updateMany({}, { $unset: { isStopped: '' } });
    expect((await messagesIn(chat))[1]).toMatchObject({ isStopped: false });
  });
});

describe('the heartbeat', () => {
  it('is sent only while there is nothing else to send', async () => {
    const heartbeats = express().get('/', async (_req, res) => {
      const events = createEventStream(res, 40);
      for (let count = 0; count < 5; count++) {
        events.send({ count });
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      events.close();
    });
    const { text } = await request(heartbeats).get('/').expect(200);
    const blocks = text.trimEnd().split('\n\n');
    expect(blocks.slice(0, 5).every((block) => block.startsWith('data: '))).toBe(true);
    expect(blocks.slice(5)).toContain(': heartbeat');
    expect(blocks.slice(5).every((block) => block === ': heartbeat')).toBe(true);
  });
});
