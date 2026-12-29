import type { Memory, MemoryCard, Message } from '@assistant/contracts';
import cardContract from '@assistant/contracts/schemas/memory-card.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCardsService } from '../src/modules/cards/cards.service.js';
import { createPlans } from '../src/modules/cards/plans.js';
import {
  createChatService,
  type AskAi,
  type AskOptions,
} from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { createMemoriesRepository } from '../src/modules/memories/memories.repository.js';
import { createMemoriesService } from '../src/modules/memories/memories.service.js';
import {
  createMemoryPicker,
  type EmbedMemories,
} from '../src/modules/memories/memory-picker.js';
import { createMemoryTools } from '../src/modules/memories/memory-tools.js';
import { createTaskPasses } from '../src/modules/tasks/task-pass.js';
import { createTaskTools } from '../src/modules/tasks/task-tools.js';
import { createTasksRepository } from '../src/modules/tasks/tasks.repository.js';
import {
  ada,
  createClient,
  eventsOf,
  eve,
  says,
  timeZone,
  tokenIsUserId,
  type Method,
} from './chat-helpers.js';
import { buildApp, noLibrary, noRecord } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const isCard = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: /^[0-9a-f-]{36}$/ },
}).compile(cardContract);

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;
const askAi = vi.fn<AskAi>();
const embed = vi.fn<EmbedMemories>();
const { as, ask, send, newChat, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('memory-answers');
  const { db } = database;
  const conversations = createConversationsRepository(db);
  const messages = createMessagesRepository(db);
  const tasks = createTasksRepository(db);
  const passes = createTaskPasses('x'.repeat(40));
  const plans = createPlans(messages, tasks);
  const taskTools = createTaskTools(tasks, passes);
  const saved = createMemoriesRepository(db);
  const memories = createMemoriesService(saved, messages.forgetMemory);
  const memoryTools = createMemoryTools(saved, passes, createMemoryPicker(saved, embed));
  app = buildApp({
    auth: tokenIsUserId,
    chat: createChatService(
      ...([conversations, messages, askAi, taskTools, plans] as const),
      ...([noLibrary, noRecord, memoryTools] as const),
    ),
    cards: createCardsService(conversations, messages, tasks, plans, memories),
    ...{ memories, memoryTools, taskTools },
  });
});
beforeEach(async () => {
  await database.clear();
  askAi.mockReset().mockImplementation(says('Hello.'));
  embed.mockReset().mockResolvedValue(undefined);
});
afterAll(() => database?.close());

const api = (method: Method, path = '', user = ada) =>
  request(app)[method](`/api/v1/memories${path}`).set('authorization', `Bearer ${user}`);
const add = async (text: string, more: object = {}, user = ada): Promise<Memory> =>
  (
    await api('post', '', user)
      .send({ text, type: 'about-me', ...more })
      .expect(201)
  ).body as Memory;
const list = async (user = ada): Promise<Memory[]> =>
  (await api('get', '', user).expect(200)).body as Memory[];
const turn = (isOn: boolean) => api('patch', '/settings').send({ isOn }).expect(200);
const pause = (id: string) => api('patch', `/${id}`).send({ isPaused: true }).expect(200);
/** What the AI service got, in its newest call. */
const sentToAi = () => askAi.mock.lastCall![1].memory;

/** What the Python tool does: it asks our internal address, and shows what happened. */
async function suggest(
  { taskPass, onTool }: AskOptions,
  text: string,
  { toolId = 1, type = 'preference' } = {},
): Promise<string> {
  const response = await request(app)
    .post('/internal/memories/suggest')
    .set('authorization', `Bearer ${taskPass}`)
    .send({ toolId, text, type })
    .expect(200);
  onTool({ id: toolId, name: 'suggest_memory', input: '', status: 'done' });
  return response.body.outcome as string;
}
let outcomes: string[] = [];
const suggests =
  (...texts: string[]): AskAi =>
  async (_turns, options) => {
    outcomes = [];
    for (const [index, text] of texts.entries()) {
      outcomes.push(await suggest(options, text, { toolId: index + 1 }));
    }
    options.onText('Sure.');
    return { isCutOff: false };
  };
const cardOf = (message: Message | undefined) => message?.tools[0]?.memory;
async function chatWithCard(question = 'I like short answers. What is Docker?') {
  askAi.mockImplementationOnce(suggests('I like short answers'));
  const chat = await newChat();
  const answer = await ask(chat, question);
  const card = cardOf(answer)!;
  expect(isCard(card), JSON.stringify(isCard.errors)).toBe(true);
  return { chat, answer, card };
}
const press = (
  { chat, answer, card }: Awaited<ReturnType<typeof chatWithCard>>,
  choice: 'save' | 'decline',
  { user = ada, ...more }: { user?: string; text?: string; memoryId?: string } = {},
) =>
  as(user, 'post', `/${chat}/messages/${answer.id}/cards/1/memory/answer`).send({
    ...{ choice, memoryId: card.memoryId, text: card.text, type: card.type, ...more },
  });
const allRows = async () =>
  JSON.stringify(await database.db.collection('messages').find().toArray());

describe('memories in an answer', () => {
  it('are given to the AI, and the message and the receipt say so', async () => {
    const memory = await add('I live in Lisbon');
    const chat = await newChat();
    const answer = await ask(chat, 'Hi');
    expect(sentToAi()).toEqual({
      ...{ given: ['I live in Lisbon'], isComplete: true },
      ...{ mustSuggest: false, isForgetting: false },
    });
    expect(answer.memories).toEqual([memory.id]);
    expect(answer.receipt?.memories).toBe(1);
    // Only the ID and the number are kept in the chat, never the text.
    expect(JSON.stringify(await messagesIn(chat))).not.toContain('Lisbon');
    expect(await allRows()).not.toContain('Lisbon');
  });

  it('leave out paused ones, those of other people, and all if memory is off', async () => {
    const paused = await add('I like tea');
    await pause(paused.id);
    await add('I am Eve', {}, eve);
    await add('I live in Lisbon');
    const chat = await newChat();
    await ask(chat, 'Hi');
    expect(sentToAi().given).toEqual(['I live in Lisbon']);

    await turn(false);
    const answer = await ask(chat, 'Hi again');
    expect(sentToAi().given).toEqual([]);
    expect(answer).not.toHaveProperty('memories');
    expect(answer.receipt?.memories).toBe(0);
  });

  it('are chosen again for another try, and a paused one is gone', async () => {
    const memory = await add('I live in Lisbon');
    const chat = await newChat();
    const answer = await ask(chat, 'Hi');
    await pause(memory.id);
    await as(ada, 'post', `/${chat}/messages/${answer.id}/regenerate`)
      .send({ timeZone })
      .expect(200);
    expect(sentToAi().given).toEqual([]);
    expect((await messagesIn(chat))[1]).not.toHaveProperty('memories');
  });

  it('disappear from old chats when they are deleted, but the text stays', async () => {
    const [one, two] = [await add('I like tea'), await add('I live in Lisbon')];
    askAi.mockImplementation(says('Tea in Lisbon!'));
    const chat = await newChat();
    await ask(chat, 'Hi');
    await api('delete', `/${one.id}`).expect(204);
    const [, answer] = await messagesIn(chat);
    expect(answer).toMatchObject({ memories: [two.id], content: 'Tea in Lisbon!' });
    expect(await allRows()).not.toContain(one.id);

    await api('post', '/delete-all').expect(204);
    expect((await messagesIn(chat))[1]).not.toHaveProperty('memories');
    expect(await allRows()).not.toContain(two.id);
  });

  it('that are deleted while the answer is being written leave no link', async () => {
    const memory = await add('I like tea');
    askAi.mockImplementation(async (_turns, { onText }) => {
      await api('delete', `/${memory.id}`).expect(204);
      onText('Tea?');
      return { isCutOff: false };
    });
    const chat = await newChat();
    expect(await ask(chat, 'Hi')).not.toHaveProperty('memories');
    expect(await allRows()).not.toContain(memory.id);
  });
});

describe('too many memories for one answer', () => {
  const topics = ['tea', 'chess', 'rain', 'cats', 'maps', 'jazz', 'snow', 'bread', 'ink'];
  /** Two numbers for each text: whether it is about chess, and whether it is not. */
  const numbers = (text: string) => (text.includes('chess') ? [1, 0] : [0, 1]);
  const embeds: EmbedMemories = async (question, texts) => ({
    ...{ model: 'embed', question: numbers(question), texts: texts.map(numbers) },
  });
  const addAll = async () => {
    for (const topic of topics) await add(`I know about ${topic}`);
  };

  it('gives those that fit by meaning, and up to three preferences', async () => {
    embed.mockImplementation(embeds);
    await addAll();
    for (const word of ['short', 'clear', 'kind', 'funny']) {
      await add(`Be ${word}`, { type: 'preference' });
    }
    const chat = await newChat();
    await ask(chat, 'Help me with chess');
    expect(sentToAi().given).toEqual([
      ...['Be funny', 'Be kind', 'Be clear', 'I know about chess'],
    ]);

    expect(sentToAi().isComplete).toBe(false);

    // The numbers are kept, so the second question only needs its own.
    embed.mockClear();
    await ask(chat, 'More chess');
    expect(embed.mock.calls.map(([, texts]) => texts)).toEqual([[]]);
    // The page never sees them.
    expect(JSON.stringify(await list())).not.toContain('embedding');
  });

  it('prepares a changed one again, and all of them for another model', async () => {
    embed.mockImplementation(embeds);
    await addAll();
    const chat = await newChat();
    await ask(chat, 'chess');
    const [ink] = await list();
    await api('patch', `/${ink!.id}`).send({ text: 'I play chess at night' }).expect(200);
    embed.mockClear();
    await ask(chat, 'chess');
    expect(embed.mock.calls.map(([, texts]) => texts)).toEqual([
      ['I play chess at night'],
    ]);
    expect(sentToAi().given).toHaveLength(2);

    embed.mockClear().mockImplementation(async (...given) => ({
      ...(await embeds(...given))!,
      model: 'other',
    }));
    await ask(chat, 'chess');
    expect(embed.mock.calls.map(([, texts]) => texts.length)).toEqual([0, 9]);
  });

  it('never sends a paused one to be compared', async () => {
    embed.mockImplementation(embeds);
    const secret = await add('I am paused');
    await pause(secret.id);
    await addAll();
    await ask(await newChat(), 'chess');
    expect(JSON.stringify(embed.mock.calls)).not.toContain('paused');
  });

  it('goes by words if searching by meaning does not work', async () => {
    await addAll();
    await ask(await newChat(), 'What do you know about chess?');
    expect(sentToAi().given).toContain('I know about chess');
    expect(sentToAi().given.length).toBeLessThanOrEqual(8);
  });

  it('never gives more than fits, also with few long ones', async () => {
    for (const letter of ['a', 'b', 'c', 'd'])
      await add(`chess ${`${letter} `.repeat(140)}z`);
    await ask(await newChat(), 'chess');
    expect(sentToAi().given).toHaveLength(3);
  });

  it('leaves them out if the question itself needs all the room', async () => {
    await add('I like tea');
    await ask(await newChat(), 'नमस्ते '.repeat(480));
    expect(sentToAi().given).toEqual([]);
  });

  it('can be stopped meanwhile, and the AI is never asked', async () => {
    await addAll();
    const chat = await newChat();
    embed.mockImplementation(async (_question, _texts, stopped) => {
      if (!stopped.aborted) {
        await new Promise((resolve) => stopped.addEventListener('abort', resolve));
      }
      return undefined;
    });
    const answer = send(chat, 'chess').then((response) => response);
    await vi.waitFor(() => expect(embed).toHaveBeenCalled());
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    expect(eventsOf(await answer).at(-1)).toMatchObject({ code: 'STOPPED' });
    expect(askAi).not.toHaveBeenCalled();
  });
});

describe('a suggested memory', () => {
  it('shows the words of the person, and saves nothing by itself', async () => {
    const { card } = await chatWithCard();
    expect(card).toMatchObject({
      ...{ status: 'waiting', text: 'I like short answers', type: 'preference' },
      ...{ memoryId: expect.any(String), problem: null },
    });
    expect(outcomes).toEqual(['shown']);
    expect(await list()).toEqual([]);
  });

  it('is saved by a click, and a double click saves it once', async () => {
    const shown = await chatWithCard();
    const both = await Promise.all([press(shown, 'save'), press(shown, 'save')]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    await press(shown, 'save').expect(200);
    const [memory, ...others] = await list();
    expect(others).toEqual([]);
    expect(memory).toMatchObject({ text: 'I like short answers', type: 'preference' });
    // From now on, the text is in one place only, so deleting it is real.
    const { chat } = shown;
    expect(cardOf((await messagesIn(chat))[1])).toMatchObject({
      ...{ status: 'saved', text: '', memoryId: memory!.id },
    });
    await press(shown, 'decline').expect(409);
  });

  it('can be edited before it is saved', async () => {
    const shown = await chatWithCard();
    await press(shown, 'save', { text: 'I like answers with two lines' }).expect(200);
    expect((await list()).map(({ text }) => text)).toEqual([
      'I like answers with two lines',
    ]);
    // The old words are not offered again.
    await chatWithCardless('I like short answers. And Kubernetes?', 'declined');
  });

  it('becomes "deleted" with its memory, and can be saved again later', async () => {
    const shown = await chatWithCard();
    await press(shown, 'save').expect(200);
    const [memory] = await list();
    await api('delete', `/${memory!.id}`).expect(204);
    const [question, answer] = await messagesIn(shown.chat);
    expect(cardOf(answer)).toMatchObject({ status: 'deleted', text: '', memoryId: null });
    // What the person wrote themself stays, and so does the answer.
    expect(question?.content).toContain('short answers');
    expect(answer?.content).toBe('Sure.');
    await press(shown, 'save').expect(409);
    expect(await list()).toEqual([]);
  });

  async function chatWithCardless(question: string, outcome: string, quote?: string) {
    askAi.mockImplementationOnce(suggests(quote ?? 'I like short answers'));
    const answer = await ask(await newChat(), question);
    expect(answer.tools).toEqual([]);
    expect(outcomes).toEqual([outcome]);
  }

  it('is never offered again after "No thanks"', async () => {
    const shown = await chatWithCard();
    await Promise.all([press(shown, 'decline'), press(shown, 'decline')]);
    await press(shown, 'decline').expect(200);
    await press(shown, 'save').expect(409);
    expect(await list()).toEqual([]);
    await chatWithCardless('I like short answers! And Git?', 'declined');
    // Only a fingerprint is kept, and it goes with "Delete all".
    const rows = await database.db.collection('declinedMemories').find().toArray();
    expect(JSON.stringify(rows)).not.toContain('short');
    await api('post', '/delete-all').expect(204);
    await chatWithCard();
  });

  it('has one result if "Save" and "No thanks" come at once', async () => {
    const shown = await chatWithCard();
    const both = await Promise.all([press(shown, 'save'), press(shown, 'decline')]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { status } = cardOf((await messagesIn(shown.chat))[1])!;
    expect(await list()).toHaveLength(status === 'saved' ? 1 : 0);
  });

  it('is not offered if it is a secret, known, invented, or memory is off', async () => {
    await chatWithCardless(
      ...(['My password is hunter2, hi', 'secret', 'my password is hunter2'] as const),
    );
    await chatWithCardless('Where is Lisbon?', 'not-their-words', 'I live in Berlin');
    await add('I like short answers');
    await chatWithCardless('i like short answers.', 'known');
    await turn(false);
    await chatWithCardless('I like long answers', 'off', 'I like long answers');
  });

  it('comes at most once in an answer', async () => {
    askAi.mockImplementation(suggests('I like tea', 'I live in Lisbon'));
    const answer = await ask(await newChat(), 'I like tea. I live in Lisbon.');
    expect(outcomes).toEqual(['shown', 'one-only']);
    expect(answer.tools).toHaveLength(1);
  });

  it('is refused after a document was read, and the receipt says so', async () => {
    let outcome = '';
    askAi.mockImplementation(async (_turns, options) => {
      const search = { files: 1, problem: null, model: 'embed', unfinished: null };
      options.onTool({
        ...({ id: 1, name: 'search_documents', input: '', status: 'done' } as const),
        search: { places: 2, ...search },
      });
      outcome = await suggest(options, 'I like tea', { toolId: 2 });
      options.onText('No.');
      return { isCutOff: false };
    });
    const answer = await ask(await newChat(), 'I like tea. What does my file say?');
    expect(outcome).toBe('locked');
    expect(answer.tools.map(({ name }) => name)).toEqual(['search_documents']);
    expect(answer.receipt?.refused).toEqual([
      { what: 'suggest_memory', reason: 'after-reading', count: 1 },
    ]);
  });

  it('checks secrets, the switch and the limit again when it is saved', async () => {
    const shown = await chatWithCard();
    await press(shown, 'save', { text: 'My password is hunter2' }).expect(400);
    await press(shown, 'save', { text: ' ' }).expect(400);
    await press(shown, 'save', { memoryId: randomUUID() }).expect(409);
    await turn(false);
    const refused = await press(shown, 'save').expect(409);
    expect(refused.body.code).toBe('MEMORY_OFF');
    expect(await list()).toEqual([]);
    await turn(true);
    await press(shown, 'save').expect(200);
  });

  it('uses the memory that is there already, instead of a second one', async () => {
    const shown = await chatWithCard();
    const existing = await add('I like short answers');
    const { body } = await press(shown, 'save').expect(200);
    expect(cardOf(body as Message)?.memoryId).toBe(existing.id);
    expect(await list()).toHaveLength(1);
  });

  it('belongs to one person, and its pass works for one answer', async () => {
    const shown = await chatWithCard();
    await press(shown, 'save', { user: eve }).expect(404);
    await as('nobody', 'post', `/${shown.chat}/messages/x/cards/1/memory/answer`).expect(
      401,
    );
    const old = askAi.mock.lastCall![1].taskPass;
    for (const pass of [old, 'made-up', '']) {
      await request(app)
        .post('/internal/memories/suggest')
        .set('authorization', `Bearer ${pass}`)
        .send({ toolId: 1, text: 'I like tea', type: 'goal' })
        .expect(401);
    }
    expect(await list()).toEqual([]);
    expect(await list(eve)).toEqual([]);
  });

  it('waits while Nexora writes a new answer in this chat', async () => {
    const shown = await chatWithCard();
    let status = 0;
    askAi.mockImplementation(async (_turns, { onText }) => {
      ({ status } = await press(shown, 'save'));
      onText('Hi.');
      return { isCutOff: false };
    });
    await ask(shown.chat, 'Next');
    expect(status).toBe(409);
    await press(shown, 'save').expect(200);
  });

  it('gets a new card with a new ID for another try', async () => {
    const shown = await chatWithCard();
    askAi.mockImplementation(suggests('I like short answers'));
    await as(ada, 'post', `/${shown.chat}/messages/${shown.answer.id}/regenerate`)
      .send({ timeZone })
      .expect(200);
    // The old page still shows the old card.
    await press(shown, 'save').expect(409);
    const card = cardOf((await messagesIn(shown.chat))[1])!;
    await press({ ...shown, card }, 'save').expect(200);
    expect(await list()).toHaveLength(1);
  });

  it('is lost if the answer fails, and stays after Stop', async () => {
    const suggestsAnd =
      (end: (options: AskOptions) => Promise<never>): AskAi =>
      async (_turns, options) => {
        await suggest(options, 'I like tea');
        return end(options);
      };
    const chat = await newChat();
    const id = randomUUID();
    askAi.mockImplementationOnce(
      suggestsAnd(async () => {
        throw new Error('broken');
      }),
    );
    await send(chat, 'I like tea', id);
    expect(await messagesIn(chat)).toHaveLength(1);
    expect((await ask(chat, 'I like tea', id)).content).toBe('Hello.');

    askAi.mockImplementationOnce(
      suggestsAnd(async ({ stopped }) => {
        void as(ada, 'post', `/${chat}/stop`).then(() => {});
        return new Promise((_, reject) => {
          stopped.addEventListener('abort', () => reject(stopped.reason as Error));
        });
      }),
    );
    const stopped = await ask(chat, 'I like tea');
    expect(stopped).toMatchObject({ isStopped: true, content: '' });
    expect(cardOf(stopped)?.status).toBe('waiting');
  });
});

describe('"Remember that …"', () => {
  /** The AI service then calls the tool by itself. */
  const obeys: AskAi = async (turns, options) => {
    if (options.memory.mustSuggest) outcomes = [await suggest(options, 'whatever')];
    options.onText('Look at the card.');
    return { isCutOff: false };
  };
  const remember = async (text: string): Promise<MemoryCard | undefined> => {
    askAi.mockImplementation(obeys);
    return cardOf(await ask(await newChat(), text));
  };

  it('always gives a card with the words of the person', async () => {
    const card = await remember('Remember that my exam is in March.');
    expect(card).toMatchObject({ status: 'waiting', text: 'My exam is in March' });
    expect(await list()).toEqual([]);
    // Also after "No thanks", because now they asked for it.
    const shown = await chatWithCard();
    await press(shown, 'decline').expect(200);
    expect(await remember('Remember that I like short answers')).toMatchObject({
      ...{ status: 'waiting', text: 'I like short answers' },
    });
  });

  it('says why there is nothing to save', async () => {
    const card = await remember('Remember that my password is hunter2');
    expect(card).toEqual({
      ...{ status: 'refused', problem: 'secret', text: '', memoryId: null },
      type: 'about-me',
    });
    expect(await remember(`Remember that I ${'x'.repeat(300)}`)).toMatchObject({
      problem: 'too-long',
    });
    const tea = await add('I like tea');
    expect(await remember('Remember that I like tea')).toMatchObject({
      ...{ problem: 'known', memoryId: tea.id },
    });
    await turn(false);
    expect(await remember('Remember that I like jam')).toMatchObject({ problem: 'off' });
  });
});

it('"Forget …" deletes nothing', async () => {
  await add('I like tea');
  await ask(await newChat(), 'Forget that I like tea');
  expect(sentToAi()).toMatchObject({ isForgetting: true, mustSuggest: false });
  expect(await list()).toHaveLength(1);
});
