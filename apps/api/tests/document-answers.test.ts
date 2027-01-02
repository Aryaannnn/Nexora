import type {
  Document,
  Message,
  PreparingDocument,
  ToolSearch,
} from '@assistant/contracts';
import reminderSchema from '@assistant/contracts/schemas/reminder.schema.json' with { type: 'json' };
import memoryCardSchema from '@assistant/contracts/schemas/memory-card.schema.json' with { type: 'json' };
import messageContract from '@assistant/contracts/schemas/message.schema.json' with { type: 'json' };
import sourceContract from '@assistant/contracts/schemas/source.schema.json' with { type: 'json' };
import receiptContract from '@assistant/contracts/schemas/receipt.schema.json' with { type: 'json' };
import toolContract from '@assistant/contracts/schemas/tool-use.schema.json' with { type: 'json' };
import emailContract from '@assistant/contracts/schemas/email-draft.schema.json' with { type: 'json' };
import planContract from '@assistant/contracts/schemas/study-plan.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createChatService,
  type AskAi,
  type AskOptions,
} from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import {
  createMessagesRepository,
  type MessagesRepository,
} from '../src/modules/chat/messages.repository.js';
import { createLibrary, keepRealNumbers } from '../src/modules/chat/sources.js';
import { createTaskPasses } from '../src/modules/tasks/task-pass.js';
import { createTaskTools, type TaskTools } from '../src/modules/tasks/task-tools.js';
import { createTasksRepository } from '../src/modules/tasks/tasks.repository.js';
import {
  ada,
  createClient,
  eve,
  eventsOf,
  says,
  timeZone,
  tokenIsUserId,
} from './chat-helpers.js';
import { buildApp, noPlans, noRecord, noMemory } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const isMessage = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: /^[0-9a-f-]{36}$/, 'date-time': (v: string) => !!Date.parse(v) },
})
  .addSchema(reminderSchema, 'reminder.schema.json')
  .addSchema(sourceContract, 'source.schema.json')
  .addSchema(receiptContract, 'receipt.schema.json')
  .addSchema(memoryCardSchema, 'memory-card.schema.json')
  .addSchema(toolContract, 'tool-use.schema.json')
  .addSchema(emailContract, 'email-draft.schema.json')
  .addSchema(planContract, 'study-plan.schema.json')
  .compile(messageContract);

const handbook = randomUUID();
const notes = randomUUID();
const evesFile = randomUUID();

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let messages: MessagesRepository;
let taskTools: TaskTools;
let app: Express;
let askAi: AskAi;
let files: Record<string, Document[]>;
let unfinished: PreparingDocument[];
let options: AskOptions[];

const { as, ask, send, newChat, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('document-answers');
});
beforeEach(async () => {
  await database.clear();
  files = {
    [ada]: [file(handbook, 'handbook.pdf'), file(notes, 'notes.txt', 'txt')],
    [eve]: [file(evesFile, 'eve.pdf')],
  };
  unfinished = [];
  options = [];
  askAi = says('Hello.');
  messages = createMessagesRepository(database.db);
  taskTools = createTaskTools(
    createTasksRepository(database.db),
    createTaskPasses('only-for-tests-'.repeat(3)),
  );
  const library = createLibrary({
    list: async (userId) => files[userId] ?? [],
    unsearchable: async () => unfinished,
  });
  app = buildApp({
    auth: tokenIsUserId,
    chat: createChatService(
      createConversationsRepository(database.db),
      messages,
      (turns, given) => {
        options.push(given);
        return askAi(turns, given);
      },
      taskTools,
      noPlans,
      library,
      noRecord,
      noMemory,
    ),
  });
});
afterAll(() => database?.close());

function file(id: string, name: string, kind: Document['kind'] = 'pdf'): Document {
  return {
    ...{ id, name, kind, size: 1, status: 'ready', problem: null, pageCount: 9 },
    ...{ emptyPages: 0, createdAt: new Date().toISOString() },
  };
}

const search: ToolSearch = {
  ...{ places: 2, files: 2, problem: null, model: 'embed', unfinished: null },
};
const tool = {
  ...{ id: 1, name: 'search_documents' as const, input: 'fee?', status: 'done' as const },
  search,
};
const place = (number: number, documentId = handbook) => ({
  ...{ number, documentId, page: 3, quote: 'It costs 54 euros.' },
});

/** An AI that reads the handbook and uses these places. */
const reads =
  (text: string, ...places: ReturnType<typeof place>[]): AskAi =>
  async (_turns, { onTool, onSource, onText }) => {
    onTool(tool);
    places.forEach(onSource);
    onText(text);
    return { isCutOff: false };
  };

const sendTo = (chat: string, documents: string, id: string = randomUUID()) =>
  as(ada, 'post', `/${chat}/messages`).send({
    ...{ id, content: 'What is the fee?', timeZone, documents },
  });

const answerIn = async (chat: string) => (await messagesIn(chat)).at(-1) as Message;

it('saves the sources with the answer, with the name from our own records', async () => {
  askAi = reads('It is 54 [1].', place(1));
  const chat = await newChat();
  const events = eventsOf(await send(chat, 'Fee?').expect(200));
  const source = {
    ...place(1),
    ...{ name: 'handbook.pdf', kind: 'pdf', isDeleted: false },
  };
  expect(events[2]).toEqual({ type: 'source', source });
  const answer = await answerIn(chat);
  expect(answer.sources).toEqual([source]);
  expect(answer.tools).toEqual([tool]);
  expect(isMessage(answer), JSON.stringify(isMessage.errors)).toBe(true);
});

it('drops false numbers, and sources that are not from this person', async () => {
  askAi = reads('One [1], two [2, 3], three [9].', place(1), place(2, evesFile));
  const chat = await newChat();
  const answer = await ask(chat, 'Fee?');
  expect(answer.content).toBe('One [1], two, three.');
  expect(answer.sources.map(({ number }) => number)).toEqual([1]);
});

it.each([
  ['`a[1]` and [2]', '`a[1]` and'],
  ['```\nb[1]\n```\nx [1]', '```\nb[1]\n```\nx [1]'],
  ['[2024] and [ 1 ;1]', '[2024] and [1][1]'],
])('keeps only real numbers in %j', (text, expected) => {
  const source = { ...place(1), name: 'a', kind: 'pdf' as const, isDeleted: false };
  expect(keepRealNumbers(text, [source])).toBe(expected);
});

it('sends what may be searched, and never lets anyone choose a stranger’s file', async () => {
  const chat = await newChat();
  await sendTo(chat, handbook).expect(200);
  await sendTo(chat, 'all').expect(200);
  await send(chat, 'Hi').expect(200);
  const seen = options.map(({ documents }) => [
    documents.documentId,
    documents.mustSearch,
  ]);
  expect(seen).toEqual([
    [handbook, true],
    [null, true],
    [null, false],
  ]);
  expect(options[0]?.documents).toMatchObject({
    userId: ada,
    files: 2,
    unfinished: null,
  });

  const before = await messagesIn(chat);
  const response = await sendTo(chat, evesFile).expect(409);
  expect(response.body.code).toBe('FILE_GONE');
  await sendTo(chat, 'everything').expect(400);
  expect(await messagesIn(chat)).toEqual(before); // Nothing was saved.
});

it('says which files are not finished yet', async () => {
  const [first, second] = files[ada] as [Document, Document];
  unfinished = [{ documentId: handbook, done: 8, total: 40, hasFailed: false }];
  const chat = await newChat();
  await sendTo(chat, handbook).expect(200);
  await sendTo(chat, notes).expect(200);
  files[ada] = [first, { ...second, status: 'reading' }];
  await sendTo(chat, 'all').expect(200);
  expect(options.map(({ documents: { unfinished } }) => unfinished)).toEqual([
    { files: 1, done: 8, total: 40 },
    null,
    { files: 2, done: 8, total: null },
  ]);
});

it('removes the quote when the file is deleted, and only this quote', async () => {
  askAi = reads('A [1], B [2].', place(1), place(2, notes));
  const chat = await newChat();
  await send(chat, 'Fee?').expect(200);
  await messages.removeQuotes(eve, handbook); // Someone else cannot do it.
  expect((await answerIn(chat)).sources[0]?.quote).toBe('It costs 54 euros.');

  await messages.removeQuotes(ada, handbook);
  const answer = await answerIn(chat);
  expect(answer.sources).toEqual([
    expect.objectContaining({ name: 'handbook.pdf', quote: null, isDeleted: true }),
    expect.objectContaining({ name: 'notes.txt', isDeleted: false }),
  ]);
  expect(answer.sources[1]?.quote).toBe('It costs 54 euros.');
  expect(isMessage(answer)).toBe(true);
});

it('removes the quote if the file is deleted while the answer is written', async () => {
  askAi = async (turns, given) => {
    const result = await reads('A [1].', place(1))(turns, given);
    files[ada] = [];
    await messages.removeQuotes(ada, handbook); // Comes too early for this answer.
    return result;
  };
  const chat = await newChat();
  const answer = await ask(chat, 'Fee?');
  expect(answer.sources).toMatchObject([{ quote: null, isDeleted: true }]);
  expect((await answerIn(chat)).sources).toEqual(answer.sources);
});

it('retry, regenerate and edit search in the same file again', async () => {
  const chat = await newChat();
  const id = randomUUID();
  askAi = async () => {
    throw new Error('broken');
  };
  await sendTo(chat, handbook, id);
  askAi = reads('A [1].', place(1));
  // The page may have another choice by now. The saved one counts.
  await sendTo(chat, 'auto', id).expect(200);
  const first = await answerIn(chat);
  expect(first.sources).toHaveLength(1);

  askAi = reads('B [2].', place(2));
  const regenerate = `/${chat}/messages/${first.id}/regenerate`;
  await as(ada, 'post', regenerate).send({ timeZone }).expect(200);
  expect(await answerIn(chat)).toMatchObject({
    content: 'B [2].',
    sources: [{ number: 2 }],
  });

  askAi = says('No idea.');
  const edit = { content: 'And the deposit?', timeZone };
  await as(ada, 'post', `/${chat}/messages/${id}/edit`).send(edit).expect(200);
  expect(await answerIn(chat)).toMatchObject({ content: 'No idea.', sources: [] });
  expect(options.map(({ documents }) => documents.documentId)).toEqual(
    Array(4).fill(handbook),
  );

  // Once the file is gone, the old question and answer stay as they are.
  files[ada] = [];
  const before = await messagesIn(chat);
  await as(ada, 'post', `/${chat}/messages/${id}/edit`).send(edit).expect(409);
  const last = `/${chat}/messages/${before[1]?.id}/regenerate`;
  await as(ada, 'post', last).send({ timeZone }).expect(409);
  expect(await messagesIn(chat)).toEqual(before);
});

it('keeps the sources of a stopped answer', async () => {
  const chat = await newChat();
  askAi = (_turns, { onTool, onSource, onText, stopped }) =>
    new Promise((_resolve, reject) => {
      onTool(tool);
      onSource(place(1));
      onText('It is 54 [1]. And');
      onSource(place(2)); // Its number did not come any more.
      stopped.addEventListener('abort', () => reject(stopped.reason));
      void as(ada, 'post', `/${chat}/stop`).expect(204).then();
    });
  const answer = await ask(chat, 'Fee?');
  expect(answer).toMatchObject({ isStopped: true, content: 'It is 54 [1]. And' });
  expect(answer.sources.map(({ number }) => number)).toEqual([1]);
});

it('a document cannot change tasks, even if the AI service allowed it', async () => {
  const task = { toolId: 2, title: 'Send money', due: null, priority: null };
  const outcomes: string[] = [];
  const attempt = async (pass: string) => {
    const work = taskTools.add(pass, task);
    outcomes.push(await work.then(({ outcome }) => outcome).catch((e) => e.code));
  };
  const finish = { toolId: 3, title: 'Send money', due: null };
  askAi = async (_turns, { onTool, onText, taskPass }) => {
    onTool({ ...tool, search: { ...search, places: 0 } });
    await attempt(taskPass); // Nothing was read, so this is fine.
    onTool(tool);
    await attempt(taskPass);
    await taskTools.complete(taskPass, finish).catch((e) => outcomes.push(e.code));
    onText('Done.');
    return { isCutOff: false };
  };
  await send(await newChat(), 'Read it').expect(200);
  expect(outcomes).toEqual(['added', 'TASKS_LOCKED', 'TASKS_LOCKED']);
});

it('does not show old numbers to the model again', async () => {
  askAi = reads('It is 54 [1].', place(1));
  const chat = await newChat();
  await send(chat, 'Fee?').expect(200);
  let seen: string[] = [];
  askAi = async (turns, given) => {
    seen = turns.map(({ content }) => content);
    return says('Yes.')(turns, given);
  };
  await send(chat, 'Sure?').expect(200);
  expect(seen).toEqual(['Fee?', 'It is 54.', 'Sure?']);
});
