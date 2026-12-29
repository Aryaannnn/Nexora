import type { AnswerRecord, Message, Receipt } from '@assistant/contracts';
import receiptContract from '@assistant/contracts/schemas/receipt.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createChatService, type AskAi } from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import type { CollectRecord } from '../src/modules/chat/receipts.js';
import { createTaskPasses } from '../src/modules/tasks/task-pass.js';
import { createTaskTools, type TaskTools } from '../src/modules/tasks/task-tools.js';
import { createTasksRepository } from '../src/modules/tasks/tasks.repository.js';
import { AppError } from '../src/shared/app-error.js';
import {
  ada,
  createClient,
  eve,
  remoteControlledAi,
  says,
  timeZone,
  tokenIsUserId,
} from './chat-helpers.js';
import { buildApp, noLibrary, noPlans, noMemory } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const isReceipt = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: /^[0-9a-f-]{36}$/, 'date-time': (v: string) => !!Date.parse(v) },
}).compile(receiptContract);

const quiet: AnswerRecord = {
  ...{ model: 'test:4b', modelCalls: 1, tools: [], documentIds: [], sent: [] },
  ...{ refused: [], isComplete: true },
};
const weather: AnswerRecord = {
  ...quiet,
  modelCalls: 2,
  tools: ['weather'],
  sent: [
    { to: 'open-meteo', what: 'place-name', result: 'sent', count: 1 },
    { to: 'open-meteo', what: 'coordinates', result: 'sent', count: 1 },
  ],
};
const file = randomUUID();

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;
let taskTools: TaskTools;
const askAi = vi.fn<AskAi>();
const collect = vi.fn<CollectRecord>();
const { as, ask, send, newChat, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('receipts');
});
beforeEach(async () => {
  await database.clear();
  askAi.mockReset().mockImplementation(says('Hello.'));
  collect.mockReset().mockResolvedValue(quiet);
  taskTools = createTaskTools(
    createTasksRepository(database.db),
    createTaskPasses('only-for-tests-'.repeat(3)),
  );
  app = buildApp({
    auth: tokenIsUserId,
    chat: createChatService(
      createConversationsRepository(database.db),
      createMessagesRepository(database.db),
      askAi,
      taskTools,
      noPlans,
      noLibrary,
      collect,
      noMemory,
    ),
  });
});
afterAll(() => database?.close());

function receiptOf(message: Message | undefined): Receipt {
  const receipt = message?.receipt;
  expect(isReceipt(receipt), JSON.stringify(isReceipt.errors)).toBe(true);
  return receipt!;
}
const regenerate = (chat: string, id: string) =>
  as(ada, 'post', `/${chat}/messages/${id}/regenerate`).send({ timeZone });
const latest = async (user = ada) =>
  (await as(user, 'get', '/latest-receipt').expect(200)).body as Receipt | null;
const add = (pass: string, toolId = 1, title = `Buy milk ${toolId}`) =>
  taskTools.add(pass, { toolId, title, due: null, priority: null });

it('is saved with an answer that sent nothing', async () => {
  const chat = await newChat();
  const answer = await ask(chat, 'Hi');
  expect(receiptOf(answer)).toEqual({
    memories: 0,
    ...{ state: 'nothing-left', outcome: 'done', model: 'test:4b', modelCalls: 1 },
    ...{ finishedAt: expect.any(String), durationMs: expect.any(Number) },
    ...{ tools: [], documentIds: [], sent: [], changed: [], isLocked: false },
    refused: [],
  });
  expect((await messagesIn(chat))[1]?.receipt).toEqual(answer.receipt);
  expect((await messagesIn(chat))[0]).not.toHaveProperty('receipt');
});

it('says what the weather sent, but not which place', async () => {
  askAi.mockImplementation(async (_turns, { onTool, onText }) => {
    onTool({ id: 1, name: 'weather', input: 'Paris', status: 'done' });
    onText('It rains in Paris.');
    return { isCutOff: false };
  });
  collect.mockResolvedValue(weather);
  const receipt = receiptOf(await ask(await newChat(), 'Weather in Paris?'));
  expect(receipt).toMatchObject({
    ...{ state: 'something-left', sent: weather.sent },
    tools: [{ name: 'weather', count: 1 }],
  });
  expect(JSON.stringify(receipt)).not.toContain('Paris');
});

it.each([
  ['the record is missing', undefined],
  ['the work had not ended', { ...quiet, isComplete: false }],
  [
    'a connection failed',
    { ...weather, sent: [{ ...weather.sent[0]!, result: 'no-connection' as const }] },
  ],
])('never says "nothing left" if %s', async (_why, record) => {
  collect.mockResolvedValue(record);
  const receipt = receiptOf(await ask(await newChat(), 'Hi'));
  expect(receipt.state).toBe('not-known');
  expect(receipt.model).toBe(record ? 'test:4b' : null);
});

it('says so if something left before the record broke off', async () => {
  collect.mockResolvedValue({ ...weather, isComplete: false });
  expect(receiptOf(await ask(await newChat(), 'Hi')).state).toBe('something-left');
});

it('counts real changes, and names no task', async () => {
  askAi.mockImplementation(async (_turns, { onText, taskPass }) => {
    await add(taskPass, 1);
    await add(taskPass, 2);
    await add(taskPass, 3, 'Buy milk 2'); // It is there already, so nothing changes.
    onText('Added.');
    return { isCutOff: false };
  });
  const receipt = receiptOf(await ask(await newChat(), 'Add milk'));
  expect(receipt.changed).toEqual([{ kind: 'added', count: 2 }]);
  expect(JSON.stringify(receipt)).not.toContain('milk');
});

it('shows a file, the lock and every refused task', async () => {
  const search = { places: 1, files: 1, problem: null, model: 'embed', unfinished: null };
  askAi.mockImplementation(async (_turns, { onTool, onText, taskPass }) => {
    const input = 'my private question';
    onTool({ id: 1, name: 'search_documents', input, status: 'done', search });
    // Python refuses first. This one gets past it, and Node.js refuses it.
    await expect(add(taskPass, 2)).rejects.toThrow();
    onText('Done.');
    return { isCutOff: false };
  });
  const refused = { what: 'add_task', reason: 'after-reading', count: 1 } as const;
  collect.mockResolvedValue({
    ...quiet,
    ...{ tools: ['search_documents'], documentIds: [file], refused: [refused] },
  });
  const receipt = receiptOf(await ask(await newChat(), 'Read it'));
  expect(receipt).toMatchObject({
    ...{ state: 'nothing-left', documentIds: [file], isLocked: true, changed: [] },
    refused: [{ ...refused, count: 2 }],
  });
  expect(JSON.stringify(receipt)).not.toContain('private');
});

it('a stopped answer has one, with everything that happened before', async () => {
  const remote = remoteControlledAi();
  askAi.mockImplementation(remote.ai);
  collect.mockResolvedValue(weather);
  const chat = await newChat();
  const answer = ask(chat, 'Weather?');
  await remote.started;
  remote.write('It is');
  await as(ada, 'post', `/${chat}/stop`).expect(204);
  expect(receiptOf(await answer)).toMatchObject({
    ...{ outcome: 'stopped', state: 'something-left' },
  });
});

it('a try without an answer leaves its receipt at the question', async () => {
  const chat = await newChat();
  const id = randomUUID();
  const remote = remoteControlledAi();
  askAi.mockImplementationOnce(remote.ai);
  const stopped = send(chat, 'Weather?', id).then();
  await remote.started;
  await as(ada, 'post', `/${chat}/stop`).expect(204);
  await stopped;
  expect(receiptOf((await messagesIn(chat))[0]).outcome).toBe('stopped');

  askAi.mockRejectedValueOnce(new AppError(502, 'AI_FAILED', 'No.'));
  collect.mockResolvedValueOnce(weather);
  await send(chat, 'Weather?', id);
  const [question, ...others] = await messagesIn(chat);
  expect(others).toEqual([]);
  const failed = receiptOf(question);
  expect(failed).toMatchObject({ outcome: 'failed', state: 'something-left' });
  expect(await latest()).toEqual(failed);

  // The next try works. What the failed one sent stays visible.
  const answer = await ask(chat, 'Weather?', id);
  expect(receiptOf(answer).state).toBe('nothing-left');
  expect((await messagesIn(chat))[0]?.receipt).toEqual(failed);
  expect(await latest()).toEqual(answer.receipt);
});

it('a failed new answer leaves the old receipt alone, and an edit clears it', async () => {
  const chat = await newChat();
  const old = await ask(chat, 'Hi');
  askAi.mockRejectedValueOnce(new AppError(502, 'AI_FAILED', 'No.'));
  collect.mockResolvedValueOnce(weather);
  await regenerate(chat, old.id);
  const [question, answer] = await messagesIn(chat);
  expect(answer).toEqual(old);
  expect(receiptOf(question)).toMatchObject({
    ...{ outcome: 'failed', state: 'something-left' },
  });

  collect.mockResolvedValueOnce(weather);
  await regenerate(chat, old.id).expect(200);
  expect(receiptOf((await messagesIn(chat))[1]).state).toBe('something-left');

  const edit = { content: 'Hello', timeZone };
  await as(ada, 'post', `/${chat}/messages/${question?.id}/edit`).send(edit).expect(200);
  expect((await messagesIn(chat))[0]).not.toHaveProperty('receipt');
});

it('a new draft that got too long counts as failed', async () => {
  const chat = await newChat();
  const old = await ask(chat, 'Write an email');
  askAi.mockImplementationOnce(async (_turns, { onTool }) => {
    onTool({ id: 1, name: 'unfinished', input: '', status: 'failed' });
    return { isCutOff: false };
  });
  await regenerate(chat, old.id);
  const [question, answer] = await messagesIn(chat);
  expect(answer).toEqual(old);
  expect(receiptOf(question)).toMatchObject({ outcome: 'failed', tools: [] });
});

it('an old answer has none', async () => {
  const chat = await newChat();
  await ask(chat, 'Hi');
  const all = database.db.collection('messages');
  await all.updateMany({}, { $unset: { receipt: '' } });
  expect((await messagesIn(chat))[1]).not.toHaveProperty('receipt');
  expect(await latest()).toBeNull();
});

it('nobody sees the receipt of another person', async () => {
  collect.mockResolvedValue(weather);
  const chat = await newChat();
  await ask(chat, 'Weather?');
  expect((await latest())?.state).toBe('something-left');
  expect(await latest(eve)).toBeNull();
  await as(eve, 'get', `/${chat}/messages`).expect(404);
});

it('the model never sees it', async () => {
  const chat = await newChat();
  await ask(chat, 'First');
  await ask(chat, 'Second');
  expect(askAi.mock.lastCall?.[0]).toEqual([
    { role: 'user', content: 'First' },
    { role: 'assistant', content: 'Hello.' },
    { role: 'user', content: 'Second' },
  ]);
  const [requestId] = collect.mock.lastCall!;
  expect(requestId).toBe(askAi.mock.lastCall?.[1].requestId);
});
