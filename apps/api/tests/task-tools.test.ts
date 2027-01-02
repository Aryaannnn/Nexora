import type {
  ToolAddTask,
  ToolCompleteTask,
  ToolListTasks,
  ToolSetReminder,
  ToolTasks,
  ToolUse,
} from '@assistant/contracts';
import memoryCardSchema from '@assistant/contracts/schemas/memory-card.schema.json' with { type: 'json' };
import reminderSchema from '@assistant/contracts/schemas/reminder.schema.json' with { type: 'json' };
import toolTasksSchema from '@assistant/contracts/schemas/tool-tasks.schema.json' with { type: 'json' };
import emailSchema from '@assistant/contracts/schemas/email-draft.schema.json' with { type: 'json' };
import planSchema from '@assistant/contracts/schemas/study-plan.schema.json' with { type: 'json' };
import toolUseSchema from '@assistant/contracts/schemas/tool-use.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccessTokens } from '../src/modules/auth/access-token.js';
import { createChatService, type AskAi } from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { createTaskPasses } from '../src/modules/tasks/task-pass.js';
import { createTaskTools, type TaskTools } from '../src/modules/tasks/task-tools.js';
import {
  createTasksRepository,
  type TasksRepository,
} from '../src/modules/tasks/tasks.repository.js';
import { AppError } from '../src/shared/app-error.js';
import { addDays, wallClock } from '../src/shared/zoned-time.js';
import { ada, createClient, eventsOf, eve, says, tokenIsUserId } from './chat-helpers.js';
import { buildApp, noLibrary, noPlans, noRecord, noMemory } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const ajv = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: true },
  schemas: {
    'memory-card.schema.json': memoryCardSchema,
    'email-draft.schema.json': emailSchema,
    'study-plan.schema.json': planSchema,
    'reminder.schema.json': reminderSchema,
  },
});
const isToolTasks = ajv.compile(toolTasksSchema);
const isToolUse = ajv.compile(toolUseSchema);
const secret = 'only-for-tests-'.repeat(3);
const passes = createTaskPasses(secret);
let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let tasks: TasksRepository;
let tools: TaskTools;
let app: Express;
const askAi = vi.fn<AskAi>();
const { as, send, newChat, ask, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('task-tools');
  tasks = createTasksRepository(database.db);
});
beforeEach(async () => {
  await database.clear();
  askAi.mockReset();
  tools = createTaskTools(tasks, passes);
  const chat = createChatService(
    createConversationsRepository(database.db),
    createMessagesRepository(database.db),
    askAi,
    tools,
    noPlans,
    noLibrary,
    noRecord,
    noMemory,
  );
  app = buildApp({ auth: tokenIsUserId, chat, taskTools: tools });
});
afterAll(() => database?.close());

type Requests = {
  list: ToolListTasks;
  add: ToolAddTask;
  complete: ToolCompleteTask;
  remind: ToolSetReminder;
};
/** Does what the AI service does when the model asks for a task tool. */
const call = <A extends keyof Requests>(pass: string, action: A, body: Requests[A]) =>
  request(app)
    .post(`/internal/tasks/${action}`)
    .set('authorization', `Bearer ${pass}`)
    .send(body);

const milk = { toolId: 1, title: 'Buy milk', due: '2026-12-31', priority: null };
const today = '2026-12-28';
const titles = async (user = ada) => (await tasks.list(user)).map(({ title }) => title);
const outcome = (response: Response) => (response.body as ToolTasks).outcome;
const put = (title: string, due: string | null = null, user = ada) =>
  tasks.add(user, { title, due, priority: 'medium' });

/** Opens the tasks as a chat does when an answer begins. */
const open = (content = 'Add milk', id: string = randomUUID(), user = ada) =>
  tools.open(user, randomUUID(), { id, content });

describe('the signed pass', () => {
  it('opens only the tasks of the person in it', async () => {
    await put("Eve's secret", null, eve);
    const { pass } = await open();
    const { body } = await call(pass, 'list', { which: 'open', today }).expect(200);
    expect(body).toEqual({ outcome: 'listed', total: 0, tasks: [] });
    const done = await call(pass, 'complete', { toolId: 1, title: 'secret', due: null });
    expect(outcome(done)).toBe('not-found');
    expect(await tasks.list(eve)).toMatchObject([{ isDone: false }]);
  });

  it('ignores a user that is named in the request', async () => {
    const { pass } = await open();
    await call(pass, 'add', { ...milk, userId: eve } as ToolAddTask).expect(200);
    expect([await titles(ada), await titles(eve)]).toEqual([['Buy milk'], []]);
  });

  it('is refused when it is false, changed, too old or not a pass at all', async () => {
    const answerId = randomUUID();
    const access = await tools.open(ada, answerId, { id: randomUUID(), content: 'Hi' });
    const holder = { userId: ada, answerId };
    const [header, , signature] = access.pass.split('.');
    const claims = { sub: eve, jti: answerId, iss: 'assistant-api', aud: 'task-tools' };
    const forged = Buffer.from(JSON.stringify({ ...claims, exp: 9999999999 }));
    const login = await createAccessTokens(secret).sign({
      userId: ada,
      sessionId: answerId,
    });
    const wrong = {
      nothing: '',
      nonsense: 'not-a-pass',
      forged: `${header}.${forged.toString('base64url')}.${signature}`,
      unsigned: `${Buffer.from('{"alg":"none"}').toString('base64url')}.${forged.toString('base64url')}.`,
      anotherSecret: await createTaskPasses('x'.repeat(40)).sign(holder),
      tooOld: await createTaskPasses(secret, -1).sign(holder),
      anotherUser: await passes.sign({ userId: eve, answerId }),
      anotherAnswer: await passes.sign({ userId: ada, answerId: randomUUID() }),
      login: typeof login === 'string' ? login : JSON.stringify(login),
    };
    for (const [kind, pass] of Object.entries(wrong)) {
      const response = await call(pass, 'add', milk);
      expect([kind, response.status]).toEqual([kind, 401]);
    }
    expect(await titles(ada)).toEqual([]);
    await call(access.pass, 'add', milk).expect(200);
  });

  it('is worth nothing after the answer has ended', async () => {
    const access = await open();
    await access.close();
    await call(access.pass, 'add', milk).expect(401);
    expect(await titles()).toEqual([]);
  });

  it('cannot be used to log in', async () => {
    const { pass } = await open();
    expect(await createAccessTokens(secret).verify(pass)).toBeUndefined();
  });

  it('does not open an address for deleting', async () => {
    const { pass } = await open();
    const address = '/internal/tasks/delete';
    const response = await request(app)
      .post(address)
      .set('authorization', `Bearer ${pass}`);
    expect(response.status).toBe(404);
  });
});

describe('reading tasks', () => {
  it('uses the date where the person is', async () => {
    await put('late', '2026-12-27');
    await put('today', '2026-12-28');
    await put('tomorrow', '2026-12-29');
    await put('some day');
    const { pass } = await open();
    const read = async (which: ToolListTasks['which'], day = today) =>
      ((await call(pass, 'list', { which, today: day })).body as ToolTasks).tasks.map(
        ({ title }) => title,
      );
    expect(await read('today')).toEqual(['late', 'today']);
    expect(await read('upcoming')).toEqual(['tomorrow', 'some day']);
    expect(await read('today', '2026-12-29')).toEqual(['late', 'today', 'tomorrow']);
    expect(await read('done')).toEqual([]);
  });

  it('says how many there are when the list is long', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, index) => put(`Task ${index}`)));
    const { pass } = await open();
    const { body } = await call(pass, 'list', { which: 'open', today });
    expect(body.total).toBe(20);
    expect(body.tasks).toHaveLength(15);
  });
});

describe('adding a task', () => {
  it('writes down what was really saved', async () => {
    const { pass, changes } = await open();
    const response = await call(pass, 'add', milk);
    expect(isToolTasks(response.body)).toBe(true);
    expect(outcome(response)).toBe('added');
    expect(changes.get(1)).toEqual({
      kind: 'added',
      task: { title: 'Buy milk', due: '2026-12-31', priority: 'medium' },
    });
  });

  it('adds nothing for a new try at the same message, whatever the model says', async () => {
    const id = randomUUID();
    const first = await open('Add milk', id);
    await call(first.pass, 'add', milk);
    const second = await open('Add milk', id);
    for (const other of [milk, { ...milk, title: 'Get dairy', due: null }]) {
      expect(outcome(await call(second.pass, 'add', other))).toBe('already-added');
    }
    expect(second.changes.get(1)?.task.title).toBe('Buy milk');
    expect(await titles()).toEqual(['Buy milk']);
  });

  it('adds nothing when the same task is asked for twice, even at the same moment', async () => {
    const { pass } = await open();
    const answers = await Promise.all([
      call(pass, 'add', milk),
      call(pass, 'add', { ...milk, toolId: 2 }),
      call(pass, 'add', { ...milk, toolId: 3, title: 'buy MILK!' }),
    ]);
    expect(answers.map(outcome).sort()).toEqual([
      ...['added', 'already-added', 'already-added'],
    ]);
    expect(await titles()).toHaveLength(1);
  });

  it('adds nothing when exactly this task is waiting already', async () => {
    await put('Buy milk', milk.due);
    const { pass } = await open();
    expect(outcome(await call(pass, 'add', milk))).toBe('already-added');
    const other = { ...milk, toolId: 2, due: '2027-01-05' };
    expect(outcome(await call(pass, 'add', other))).toBe('added');
  });

  it('updates the task after an edit, and can add a second one', async () => {
    const id = randomUUID();
    const first = await open('Add milk', id);
    await call(first.pass, 'add', milk);

    const edited = await open('Add milk for Friday and bread', id);
    const friday = { ...milk, due: '2027-01-01', priority: 'high' as const };
    const bread = { ...milk, toolId: 2, title: 'Buy bread' };
    expect(outcome(await call(edited.pass, 'add', friday))).toBe('updated');
    expect(outcome(await call(edited.pass, 'add', bread))).toBe('added');
    expect(await tasks.list(ada)).toMatchObject([
      { title: 'Buy bread' },
      { title: 'Buy milk', due: '2027-01-01', priority: 'high' },
    ]);

    const again = await open('Add milk for Friday and bread', id);
    expect(outcome(await call(again.pass, 'add', friday))).toBe('already-added');
    expect(outcome(await call(again.pass, 'add', bread))).toBe('already-added');
    expect(await titles()).toHaveLength(2);
  });

  it('stops after five changes in one answer', async () => {
    const { pass } = await open();
    const results: string[] = [];
    for (const toolId of [1, 2, 3, 4, 5, 6]) {
      results.push(
        outcome(await call(pass, 'add', { ...milk, toolId, title: `T${toolId}` })),
      );
    }
    expect(results.slice(-2)).toEqual(['added', 'too-many']);
    expect(await titles()).toHaveLength(5);
  });
});

describe('completing a task', () => {
  const complete = async (title: string, due: string | null = null, said = 'Yes') => {
    const { pass } = await open(said);
    const response = await call(pass, 'complete', { toolId: 1, title, due });
    return response.body as ToolTasks;
  };

  it('finds one by a part of its title', async () => {
    await put('Call the bank');
    await put('Banking book');
    expect((await complete('the bank')).outcome).toBe('completed');
    expect((await complete('call bank')).outcome).toBe('already-completed');
    expect((await complete('dentist')).outcome).toBe('not-found');
  });

  it('changes nothing when two tasks match, until it is clear which one', async () => {
    await put('Call mum', '2026-12-29');
    await put('Call the bank', '2026-12-30');
    const unclear = await complete('call');
    expect(unclear).toMatchObject({ outcome: 'unclear', total: 2 });
    expect((await tasks.list(ada)).every(({ isDone }) => !isDone)).toBe(true);
    expect(await complete('call', '2026-12-30')).toMatchObject({
      outcome: 'completed',
      tasks: [{ title: 'Call the bank' }],
    });
  });

  it('finds a task that is told in the past, or helps to find it', async () => {
    await put('Water the plants');
    await put('Buy milk');
    expect((await complete('watered the plants')).outcome).toBe('completed');
    expect(await complete('bought milk')).toMatchObject({
      ...{ outcome: 'not-found', tasks: [{ title: 'Buy milk', isDone: false }] },
    });
  });

  it('asks when the model chose one, but the words of the person fit two', async () => {
    await put('Call mum');
    await put('Call the bank');
    const guess = await complete('Call the bank', null, 'Tick off the call task');
    expect(guess).toMatchObject({ outcome: 'unclear', total: 2 });
    const clear = await complete('Call the bank', null, 'The one with the bank');
    expect(clear).toMatchObject({ outcome: 'completed' });
  });

  it('takes the exact title before a longer one', async () => {
    await put('Buy milk');
    await put('Buy milk for the cat');
    expect(await complete('buy milk')).toMatchObject({ tasks: [{ title: 'Buy milk' }] });
  });

  it('asks when the only match has another date', async () => {
    await put('Buy milk', '2026-12-29');
    expect((await complete('milk', '2026-12-30')).outcome).toBe('unclear');
    expect(await tasks.list(ada)).toMatchObject([{ isDone: false }]);
  });

  it('does not go on to the next task on a retry', async () => {
    await put('Water the plants', '2026-12-28');
    const id = randomUUID();
    const water = { toolId: 1, title: 'plants', due: null };
    const first = await open('Done with the plants', id);
    expect(outcome(await call(first.pass, 'complete', water))).toBe('completed');
    await put('Water the plants', '2027-01-04');
    const second = await open('Done with the plants', id);
    expect(outcome(await call(second.pass, 'complete', water))).toBe('already-completed');
    expect((await tasks.list(ada)).filter(({ isDone }) => !isDone)).toHaveLength(1);
  });
});

describe('in a chat', () => {
  const card = (status: ToolUse['status']): ToolUse => ({
    ...{ id: 1, name: 'add_task', input: 'Buy milk', status },
  });
  const change = { kind: 'added', task: { title: 'Buy milk', due: milk.due } };
  const stop = (chat: string) => as(ada, 'post', `/${chat}/stop`).expect(204);
  const again = (chat: string, id: string, action: string, body: object = {}) =>
    as(ada, 'post', `/${chat}/messages/${id}/${action}`).send({
      timeZone: 'Asia/Kolkata',
      ...body,
    });

  /** An AI that adds the task, and then does what the test says. */
  const adds =
    (then: AskAi): AskAi =>
    async (turns, options) => {
      options.onTool(card('running'));
      await call(options.taskPass, 'add', milk).expect(200);
      return then(turns, options);
    };
  const answers = (text: string) =>
    adds(async (turns, options) => {
      options.onTool(card('done'));
      return says(text)(turns, options);
    });
  /** Like the real one: waits until it is stopped. */
  const waits: AskAi = (_turns, { stopped }) =>
    new Promise((_resolve, reject) => {
      stopped.addEventListener('abort', () => reject(stopped.reason as Error));
    });

  it('shows what changed, live and later', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(answers('Added.'));
    const events = eventsOf(await send(chat, 'Add milk').expect(200));
    expect(events[2]).toMatchObject({ type: 'tool', tool: { status: 'done', change } });
    const tools = (await messagesIn(chat))[1]?.tools;
    expect(tools).toMatchObject([{ change }]);
    expect(isToolUse(tools?.[0])).toBe(true);
  });

  it('still says that it was added after Stop, without any text', async () => {
    const chat = await newChat();
    let isSaved!: () => void;
    const saved = new Promise<void>((resolve) => (isSaved = resolve));
    askAi.mockImplementationOnce(
      adds((turns, options) => {
        isSaved();
        return waits(turns, options); // Never says that the tool is done.
      }),
    );
    const response = Promise.resolve(send(chat, 'Add milk', milkMessage));
    await saved;
    await stop(chat);
    expect(eventsOf(await response).at(-1)?.type).toBe('done');
    expect((await messagesIn(chat))[1]).toMatchObject({
      ...{ content: '', isStopped: true },
      tools: [{ status: 'done', change }],
    });

    // The next question tells the model what happened.
    askAi.mockImplementationOnce(says('Yes.'));
    await ask(chat, 'Is it on my list?');
    expect(askAi.mock.lastCall?.[0][1]?.content).toContain('added: Buy milk');
  });

  it('waits for a task that is being saved while Stop is pressed', async () => {
    const chat = await newChat();
    let work: PromiseLike<unknown> | undefined;
    let isSending!: () => void;
    const sending = new Promise<void>((resolve) => (isSending = resolve));
    const slow = vi.spyOn(tasks, 'countOpen').mockImplementationOnce(async () => {
      isSending();
      await new Promise((resolve) => setTimeout(resolve, 150));
      return 0;
    });
    askAi.mockImplementationOnce((turns, options) => {
      options.onTool(card('running'));
      work = call(options.taskPass, 'add', milk).then((response) => response);
      return waits(turns, options);
    });
    const response = Promise.resolve(send(chat, 'Add milk'));
    await sending;
    await stop(chat);
    await Promise.all([response, work]);
    slow.mockRestore();
    expect((await messagesIn(chat))[1]?.tools).toMatchObject([{ change }]);
    expect(await titles()).toEqual(['Buy milk']);
  });

  it('keeps the card when the AI fails after the change, and says that it failed', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(
      adds(async () => {
        throw new AppError(502, 'AI_FAILED', 'The AI could not answer.');
      }),
    );
    const events = eventsOf(await send(chat, 'Add milk', milkMessage).expect(200));
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'AI_FAILED' });
    expect((await messagesIn(chat))[1]).toMatchObject({
      ...{ content: '', isStopped: false, tools: [{ change }] },
    });
  });

  it('never adds it twice with regenerate or edit', async () => {
    const chat = await newChat();
    askAi.mockImplementation(answers('Added.'));
    const { id } = await ask(chat, 'Add milk');
    await again(chat, id, 'regenerate').expect(200);
    const [question, renewed] = await messagesIn(chat);
    expect(renewed?.tools[0]?.change?.kind).toBe('already-added');
    await again(chat, question!.id, 'edit', { content: 'Please add milk' }).expect(200);
    expect(await titles()).toEqual(['Buy milk']);
  });

  it('gives the old answer the card when a new one changed a task and failed', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(says('What do you mean?'));
    const { id } = await ask(chat, 'milk');
    askAi.mockImplementationOnce(
      adds(async () => {
        throw new AppError(502, 'AI_FAILED', 'The AI could not answer.');
      }),
    );
    await again(chat, id, 'regenerate').expect(200);
    expect((await messagesIn(chat))[1]).toMatchObject({
      ...{ content: 'What do you mean?', tools: [{ id: 1, change }] },
    });
  });

  const milkMessage = '22222222-2222-4222-8222-222222222222';
});

describe('setting a reminder', () => {
  const day = addDays(wallClock(new Date(), 'Asia/Kolkata')[0], 2);
  const nine = { day, time: '09:00', timeZone: 'Asia/Kolkata', weekdays: [] as number[] };
  const sql = { toolId: 1, title: 'Practise SQL', ...nine };
  const shown = (access: Awaited<ReturnType<typeof open>>) => access.changes.get(1);

  it('adds the task with the reminder, and the card shows what was saved', async () => {
    const access = await open('Remind me to practise SQL');
    const response = await call(access.pass, 'remind', sql).expect(200);
    expect(isToolTasks(response.body), JSON.stringify(isToolTasks.errors)).toBe(true);
    expect(outcome(response)).toBe('reminder-set');
    const task = { title: 'Practise SQL', due: day, priority: 'medium', reminder: nine };
    expect(shown(access)).toEqual({ kind: 'reminder-set', task });
    const tool = { id: 1, name: 'set_reminder', input: '', status: 'done' };
    expect(isToolUse({ ...tool, change: shown(access) })).toBe(true);
    expect(await tasks.list(ada)).toMatchObject([
      { ...task, remindsAt: expect.any(String) },
    ]);
  });

  it('uses the task that is there, and only one with the same title', async () => {
    await put('Practise SQL joins');
    await put('practise SQL');
    const { pass } = await open();
    await call(pass, 'remind', sql).expect(200);
    const [joins, plain] = (await tasks.list(ada)).sort((a, b) =>
      b.title.localeCompare(a.title),
    );
    expect([joins!.title, joins!.reminder]).toEqual(['Practise SQL joins', undefined]);
    expect([plain!.title, plain!.reminder]).toEqual(['practise SQL', nine]);
  });

  it('changes the reminder when asked for another time', async () => {
    await call((await open('at 9')).pass, 'remind', sql);
    const access = await open('no, at 10');
    await call(access.pass, 'remind', { ...sql, time: '10:00' }).expect(200);
    expect(shown(access)).toMatchObject({ kind: 'reminder-changed' });
    expect(await tasks.list(ada)).toMatchObject([{ reminder: { time: '10:00' } }]);
  });

  it('gives a repeating one no last day', async () => {
    const access = await open();
    await call(access.pass, 'remind', { ...sql, weekdays: [1, 4] }).expect(200);
    expect(await tasks.list(ada)).toMatchObject([
      { due: null, reminder: { weekdays: [1, 4] } },
    ]);
  });

  it('never sets it twice when the answer is written again', async () => {
    const question = randomUUID();
    await call((await open('Remind me', question)).pass, 'remind', sql);
    const again = await open('Remind me', question);
    // The model chooses other words and another time.
    const other = { ...sql, title: 'Do SQL training', time: '11:00' };
    expect(outcome(await call(again.pass, 'remind', other))).toBe('reminder-already-set');
    const adds = { ...milk, title: 'SQL' };
    const third = await open('Remind me', question);
    expect(outcome(await call(third.pass, 'add', adds))).toBe('already-added');
    expect(await tasks.list(ada)).toMatchObject([{ reminder: nine }]);
  });

  it('does not bring back what the person changed, took away or finished', async () => {
    const question = randomUUID();
    await put('Practise SQL');
    await call((await open('Remind me', question)).pass, 'remind', sql);
    const [{ id } = { id: '' }] = await tasks.list(ada);
    for (const change of [{ reminder: null }, { isDone: true }]) {
      await tasks.change(ada, id, change);
      const { pass } = await open('Remind me', question);
      expect(outcome(await call(pass, 'remind', sql))).toBe('reminder-already-set');
      const all = await tasks.list(ada);
      expect(all).toHaveLength(1);
      expect(all[0]!.reminder).toBeUndefined();
    }
  });

  it('moves it when the message was edited', async () => {
    const question = randomUUID();
    await call((await open('at 9', question)).pass, 'remind', sql);
    const { pass } = await open('at 10', question);
    await call(pass, 'remind', { ...sql, time: '10:00' });
    expect(await tasks.list(ada)).toMatchObject([{ reminder: { time: '10:00' } }]);
  });

  it('does not add the task a second time in the same answer', async () => {
    const { pass } = await open();
    await call(pass, 'remind', { ...sql, weekdays: [1] });
    const response = await call(pass, 'add', { ...milk, toolId: 2, title: sql.title });
    expect(outcome(response)).toBe('already-added');
    expect(await titles()).toEqual(['Practise SQL']);
  });

  it('changes nothing for a time that is over, or after reading a file', async () => {
    const access = await open();
    const past = await call(access.pass, 'remind', { ...sql, day: '2020-01-01' });
    expect(outcome(past)).toBe('past');
    access.lock();
    await call(access.pass, 'remind', sql).expect(403);
    expect(access.notes.refused).toEqual([
      { what: 'set_reminder', reason: 'after-reading', count: 1 },
    ]);
    expect(await titles()).toEqual([]);
  });

  it('sets it only for the person in the pass', async () => {
    await put('Practise SQL', null, eve);
    await call((await open()).pass, 'remind', { ...sql, userId: eve } as ToolSetReminder);
    expect((await tasks.list(eve))[0]!.reminder).toBeUndefined();
    expect((await tasks.list(ada))[0]!.reminder).toEqual(nine);
  });
});
