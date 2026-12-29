import type { ToolUse } from '@assistant/contracts';
import { ObjectId } from 'mongodb';
import type { Express } from 'express';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createChatService,
  type AskAi,
  type ChatService,
} from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { AppError } from '../src/shared/app-error.js';
import {
  ada,
  createClient,
  eventsOf,
  remoteControlledAi,
  says,
  timeZone,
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

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let chats: ChatService;
let app: Express;
const askAi = vi.fn<AskAi>();
const { as, send, newChat, ask, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('tools');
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
afterAll(() => database?.close());

const weather = (status: ToolUse['status'], id = 1): ToolUse => ({
  id,
  name: 'weather',
  input: 'Paris',
  status,
});
/** An AI that uses the weather tool and then answers. */
const looksUp =
  (answer: string, status: ToolUse['status'] = 'done'): AskAi =>
  async (_turns, { onText, onTool }) => {
    onTool(weather('running'));
    onTool(weather(status));
    onText(answer);
    return { isCutOff: false };
  };
const stop = (chat: string) => as(ada, 'post', `/${chat}/stop`).expect(204);
const change = (chat: string, id: string, action: string, body: object = {}) =>
  as(ada, 'post', `/${chat}/messages/${id}/${action}`).send({ timeZone, ...body });

/** Begins a request and waits until its AI is at work. */
async function begin(startRequest: () => PromiseLike<Response>) {
  const remote = remoteControlledAi();
  askAi.mockImplementationOnce(remote.ai);
  const response = Promise.resolve(startRequest());
  await remote.started;
  return { ...remote, response };
}

describe('an answer that used a tool', () => {
  it('shows the tool while it runs, and saves it with the answer', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(looksUp('It rains.'));
    const events = eventsOf(await send(chat, 'Weather in Paris?').expect(200));

    const [question, answer] = await messagesIn(chat);
    expect(events).toEqual([
      { type: 'started' },
      { type: 'tool', tool: weather('running') },
      { type: 'tool', tool: weather('done') },
      { type: 'text', text: 'It rains.' },
      { type: 'done', message: answer },
    ]);
    expect(answer?.tools).toEqual([weather('done')]);
    expect(question?.tools).toEqual([]);
  });

  it('passes on the time zone of the browser', async () => {
    const chat = await newChat();
    askAi.mockImplementation(says('Hi'));
    const { id } = await ask(chat, 'Hello');
    await change(chat, id, 'regenerate', { timeZone: 'Europe/Paris' }).expect(200);
    const zones = askAi.mock.calls.map(([, options]) => options.timeZone);
    expect(zones).toEqual([timeZone, 'Europe/Paris']);
  });

  it('keeps a failed tool visible', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(looksUp('I cannot reach it.', 'failed'));
    expect((await ask(chat, 'Weather?')).tools).toEqual([weather('failed')]);
  });

  it('shows messages from before there were tools', async () => {
    const chat = await newChat();
    await database.db.collection<{ _id: string }>('messages').insertOne({
      _id: 'old',
      userId: new ObjectId(ada),
      conversationId: chat,
      role: 'assistant',
      content: 'Hello',
      isCutOff: false,
      createdAt: new Date(),
    } as { _id: string });
    expect((await messagesIn(chat))[0]?.tools).toEqual([]);
  });
});

describe('Stop during a tool', () => {
  it('saves nothing when there is no text yet, and a retry works', async () => {
    const chat = await newChat();
    const id = '11111111-1111-4111-8111-111111111111';
    const work = await begin(() => send(chat, 'Weather?', id));
    work.useTool(weather('running'));
    await stop(chat);
    expect(eventsOf(await work.response).at(-1)).toMatchObject({ code: 'STOPPED' });
    expect(await messagesIn(chat)).toHaveLength(1);

    askAi.mockImplementationOnce(looksUp('It rains.'));
    await ask(chat, 'Weather?', id);
    expect(await messagesIn(chat)).toHaveLength(2);
  });

  it('keeps the text before it, and does not save the tool as still running', async () => {
    const chat = await newChat();
    const work = await begin(() => send(chat, 'Weather?'));
    work.write('Let me look.');
    work.useTool(weather('done'));
    work.useTool(weather('running', 2));
    await stop(chat);
    await work.response;
    expect((await messagesIn(chat))[1]).toMatchObject({
      content: 'Let me look.',
      isStopped: true,
      tools: [weather('done'), weather('failed', 2)],
    });
  });
});

describe('regenerate and edit', () => {
  it('replaces the tools together with the answer', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(looksUp('It rains.'));
    const { id } = await ask(chat, 'Weather in Paris?');
    askAi.mockImplementationOnce(says('It is dry.'));
    await change(chat, id, 'regenerate').expect(200);
    expect((await messagesIn(chat))[1]).toMatchObject({
      content: 'It is dry.',
      tools: [],
    });
  });

  it('keeps the old answer and its tools when the new one fails or is stopped', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(looksUp('It rains.'));
    const old = await ask(chat, 'Weather in Paris?');

    askAi.mockImplementationOnce(async (_turns, { onTool }) => {
      onTool(weather('failed'));
      throw new AppError(502, 'AI_FAILED', 'The AI could not answer.');
    });
    await change(chat, old.id, 'regenerate').expect(200);
    expect((await messagesIn(chat))[1]).toEqual(old);

    const work = await begin(() => change(chat, old.id, 'regenerate'));
    work.useTool(weather('running'));
    await stop(chat);
    await work.response;
    expect((await messagesIn(chat))[1]).toEqual(old);
  });

  it('can use a tool for an edited message', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(says('Hello'));
    await ask(chat, 'Hi');
    const [question] = await messagesIn(chat);
    askAi.mockImplementationOnce(looksUp('It rains.'));
    await change(chat, question!.id, 'edit', { content: 'Weather in Paris?' });
    expect((await messagesIn(chat))[1]?.tools).toEqual([weather('done')]);
  });
});

it('sends the model only the text of earlier answers', async () => {
  const chat = await newChat();
  askAi.mockImplementationOnce(looksUp('It rains.')).mockImplementationOnce(says('Yes.'));
  await ask(chat, 'Weather in Paris?');
  await ask(chat, 'Sure?');
  expect(askAi.mock.lastCall?.[0][1]).toEqual({
    role: 'assistant',
    content: 'It rains.',
  });
});
