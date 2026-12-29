import { randomUUID } from 'node:crypto';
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
  eve,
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
  database = await connectTestDatabase('changes');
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

const texts = async (chat: string) =>
  (await messagesIn(chat)).map(({ content }) => content);
const failing: AskAi = async (_turns, { onText }) => {
  onText('Half an ans');
  throw new AppError(502, 'AI_FAILED', 'The AI could not answer.');
};

/** A chat with two questions and two answers. */
async function longChat(user = ada) {
  const chat = await newChat(user);
  askAi.mockImplementationOnce(says('Answer 1')).mockImplementationOnce(says('Answer 2'));
  const [first, second] = [randomUUID(), randomUUID()];
  await ask(chat, 'Question 1', first, user);
  const answer = await ask(chat, 'Question 2', second, user);
  askAi.mockClear();
  return { chat, first, second, answer };
}
const regenerate = (chat: string, answerId: string, user = ada) =>
  as(user, 'post', `/${chat}/messages/${answerId}/regenerate`).send({ timeZone });
const edit = (chat: string, id: string, content: unknown, user = ada) =>
  as(user, 'post', `/${chat}/messages/${id}/edit`).send({ content, timeZone });

/** Begins a request whose AI does what the test says, and waits until it works. */
async function begin(startRequest: () => PromiseLike<Response>) {
  const remote = remoteControlledAi();
  askAi.mockImplementationOnce(remote.ai);
  const response = Promise.resolve(startRequest()); // This is what sends it.
  await remote.started;
  return { ...remote, response };
}

describe('regenerating the last answer', () => {
  it('replaces it, and asks the AI without the old answer', async () => {
    const { chat, answer } = await longChat();
    askAi.mockImplementationOnce(says('Better', ' answer'));

    const events = eventsOf(await regenerate(chat, answer.id).expect(200));

    const saved = (await messagesIn(chat)).at(-1);
    expect(events).toEqual([
      { type: 'started' },
      { type: 'text', text: 'Better' },
      { type: 'text', text: ' answer' },
      { type: 'done', message: saved },
    ]);
    expect(await texts(chat)).toEqual([
      'Question 1',
      'Answer 1',
      'Question 2',
      'Better answer',
    ]);
    expect(askAi.mock.lastCall?.[0].map(({ content }) => content)).toEqual([
      'Question 1',
      'Answer 1',
      'Question 2',
    ]);
    // The browser needs this to notice a new answer after a broken connection.
    expect(saved?.createdAt).not.toBe(answer.createdAt);
  });

  it('keeps the old answer until the new one is saved', async () => {
    const { chat, answer } = await longChat();
    const work = await begin(() => regenerate(chat, answer.id));
    work.write('Better');
    expect((await texts(chat)).at(-1)).toBe('Answer 2');
    work.finish();
    await work.response;
    expect((await texts(chat)).at(-1)).toBe('Better');
  });

  it('keeps the old answer when the AI fails halfway, and can be tried again', async () => {
    const { chat, answer } = await longChat();
    askAi.mockImplementationOnce(failing);
    const events = eventsOf(await regenerate(chat, answer.id).expect(200));
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'AI_FAILED' });
    expect((await messagesIn(chat)).at(-1)).toEqual(answer);

    askAi.mockImplementationOnce(says('Better'));
    await regenerate(chat, answer.id).expect(200);
    expect((await texts(chat)).at(-1)).toBe('Better');
  });

  it('keeps the old answer when it is stopped before the first word', async () => {
    const { chat, answer } = await longChat();
    const work = await begin(() => regenerate(chat, answer.id));
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    expect(eventsOf(await work.response).at(-1)).toMatchObject({ code: 'STOPPED' });
    expect((await messagesIn(chat)).at(-1)).toEqual(answer);
  });

  it('saves the text so far when it is stopped later', async () => {
    const { chat, answer } = await longChat();
    const work = await begin(() => regenerate(chat, answer.id));
    work.write('Better, but ');
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    await work.response;
    expect((await messagesIn(chat)).at(-1)).toMatchObject({
      content: 'Better, but',
      isStopped: true,
    });
    expect(await messagesIn(chat)).toHaveLength(4);
  });

  it('keeps the old answer when the API shuts down halfway', async () => {
    const { chat, answer } = await longChat();
    const work = await begin(() => regenerate(chat, answer.id));
    work.write('Better, but ');
    await chats.stopAll();
    await work.response;
    expect((await messagesIn(chat)).at(-1)).toEqual(answer);
  });

  it('works only for the last answer', async () => {
    const { chat, second, answer } = await longChat();
    const [, firstAnswer] = await messagesIn(chat);
    for (const id of [firstAnswer!.id, second, randomUUID()]) {
      const refused = await regenerate(chat, id).expect(409);
      expect(refused.body.code).toBe('NOT_THE_LAST_ANSWER');
    }
    expect(askAi).not.toHaveBeenCalled();
    expect((await messagesIn(chat)).at(-1)).toEqual(answer);
    askAi.mockImplementationOnce(says('Hello')); // The chat is free again.
    await ask(chat, 'Next question');
  });
});

describe('editing a message', () => {
  it('replaces it, removes everything after it, and answers again', async () => {
    const { chat, first } = await longChat();
    askAi.mockImplementationOnce(says('New answer'));

    const events = eventsOf(await edit(chat, first, '  Better question ').expect(200));

    const saved = await messagesIn(chat);
    expect(saved.map(({ content }) => content)).toEqual([
      'Better question',
      'New answer',
    ]);
    expect(saved[0]?.id).toBe(first);
    expect(events[0]).toEqual({ type: 'started' });
    expect(events.at(-1)).toEqual({ type: 'done', message: saved[1] });
    expect(askAi.mock.lastCall?.[0]).toEqual([
      { role: 'user', content: 'Better question' },
    ]);
    expect(await database.db.collection('messages').countDocuments()).toBe(2);
  });

  it('keeps what came before', async () => {
    const { chat, second } = await longChat();
    askAi.mockImplementationOnce(says('New answer'));
    await edit(chat, second, 'Better question').expect(200);
    expect(await texts(chat)).toEqual([
      'Question 1',
      'Answer 1',
      'Better question',
      'New answer',
    ]);
  });

  it('keeps the new text when the AI fails, and a retry adds no duplicate', async () => {
    const { chat, first } = await longChat();
    askAi.mockImplementationOnce(failing);
    const events = eventsOf(await edit(chat, first, 'Better question').expect(200));
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'AI_FAILED' });
    expect(await texts(chat)).toEqual(['Better question']);

    askAi.mockImplementationOnce(says('New answer'));
    await ask(chat, 'Better question', first); // What "Try again" sends.
    expect(await texts(chat)).toEqual(['Better question', 'New answer']);
  });

  it('can be stopped', async () => {
    const { chat, first } = await longChat();
    const work = await begin(() => edit(chat, first, 'Better question'));
    work.write('New');
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    await work.response;
    expect((await messagesIn(chat))[1]).toMatchObject({
      content: 'New',
      isStopped: true,
    });
  });

  it('refuses an answer, an unknown message and an empty text', async () => {
    const { chat, first, answer } = await longChat();
    const before = await messagesIn(chat);
    for (const id of [answer.id, randomUUID()]) {
      const refused = await edit(chat, id, 'I said so').expect(404);
      expect(refused.body.code).toBe('MESSAGE_NOT_FOUND');
    }
    for (const content of ['  ', undefined, 'x'.repeat(8001)]) {
      await edit(chat, first, content).expect(400);
    }
    expect(await messagesIn(chat)).toEqual(before);
    expect(askAi).not.toHaveBeenCalled();
  });

  it('touches no other chat, also not one of the same person', async () => {
    const other = await longChat();
    const theirs = await longChat(eve);
    const { chat, first } = await longChat();
    askAi.mockImplementationOnce(says('New answer'));
    await edit(chat, first, 'Better question').expect(200);
    expect(await messagesIn(other.chat)).toHaveLength(4);
    const evesMessages = await as(eve, 'get', `/${theirs.chat}/messages`).expect(200);
    expect(evesMessages.body).toHaveLength(4);
  });
});

describe('another person', () => {
  it('cannot change my messages through their own chat', async () => {
    const { chat, first, answer } = await longChat();
    const before = await messagesIn(chat);
    const theirs = await longChat(eve);
    await edit(theirs.chat, first, 'Hacked', eve).expect(404);
    await regenerate(theirs.chat, answer.id, eve).expect(409);
    expect(await messagesIn(chat)).toEqual(before);
    expect(askAi).not.toHaveBeenCalled();
  });
});

describe('one answer at a time', () => {
  it('refuses everything else in the chat while an answer is being replaced', async () => {
    const { chat, first, answer } = await longChat();
    const work = await begin(() => regenerate(chat, answer.id));
    for (const attempt of [
      regenerate(chat, answer.id),
      edit(chat, first, 'Better question'),
      send(chat, 'Next question'),
    ]) {
      expect((await attempt.expect(409)).body.code).toBe('ALREADY_ANSWERING');
    }
    work.write('Better');
    work.finish();
    await work.response;
    expect(await texts(chat)).toEqual(['Question 1', 'Answer 1', 'Question 2', 'Better']);
  });
});
