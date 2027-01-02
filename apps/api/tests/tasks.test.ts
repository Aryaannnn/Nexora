import type { Task } from '@assistant/contracts';
import reminderSchema from '@assistant/contracts/schemas/reminder.schema.json' with { type: 'json' };
import taskSchema from '@assistant/contracts/schemas/task.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTasksRepository } from '../src/modules/tasks/tasks.repository.js';
import { createTasksService } from '../src/modules/tasks/tasks.service.js';
import { ada, eve, tokenIsUserId, type Method } from './chat-helpers.js';
import { buildApp, noPlans } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;

beforeAll(async () => {
  database = await connectTestDatabase('tasks');
  const tasks = createTasksService(createTasksRepository(database.db), noPlans);
  app = buildApp({ auth: tokenIsUserId, tasks });
});
beforeEach(() => database.clear());
afterAll(() => database?.close());

const isTask = new Ajv2020({
  schemas: { 'reminder.schema.json': reminderSchema },
  formats: { uuid: /^[0-9a-f-]{36}$/, 'date-time': true },
}).compile(taskSchema);

const as = (user: string, method: Method, path = '') =>
  request(app)[method](`/api/v1/tasks${path}`).set('authorization', `Bearer ${user}`);
const milk = { title: 'Buy milk', due: '2026-12-31', priority: 'medium' } as const;
const add = async (task: object = {}, user = ada): Promise<Task> =>
  (
    await as(user, 'post')
      .send({ ...milk, ...task })
      .expect(201)
  ).body as Task;
const list = async (user = ada): Promise<Task[]> =>
  (await as(user, 'get').expect(200)).body as Task[];

describe('a person with tasks', () => {
  it('adds, changes, completes, opens and deletes one', async () => {
    const task = await add({ title: '  Buy milk ' });
    expect(isTask(task)).toBe(true);
    expect(task).toEqual({ id: expect.any(String), ...milk, isDone: false });

    const change = async (changes: object) =>
      (await as(ada, 'patch', `/${task.id}`).send(changes).expect(200)).body as Task;
    expect(await change({ due: null, priority: 'high' })).toEqual({
      ...task,
      due: null,
      priority: 'high',
    });
    expect((await change({ isDone: true })).isDone).toBe(true);
    expect((await change({ isDone: false })).isDone).toBe(false);

    await as(ada, 'delete', `/${task.id}`).expect(204);
    expect(await list()).toEqual([]);
    await as(ada, 'delete', `/${task.id}`).expect(404);
  });

  it('may add the same task twice on purpose', async () => {
    await add();
    await add();
    expect(await list()).toHaveLength(2);
  });

  it('sees the earliest first, tasks without a date later, and finished ones last', async () => {
    const done = await add({ title: 'done', due: '2020-01-01' });
    await as(ada, 'patch', `/${done.id}`).send({ isDone: true });
    await add({ title: 'some day', due: null });
    await add({ title: 'later', due: '2027-01-01' });
    await add({ title: 'low', priority: 'low' });
    await add({ title: 'high', priority: 'high' });
    const titles = (await list()).map(({ title }) => title);
    expect(titles).toEqual(['high', 'low', 'later', 'some day', 'done']);
  });

  it.each([
    [{ title: '   ' }, 'Write what needs to be done.'],
    [{ title: 'x'.repeat(121) }, 'Use a title with at most 120 characters.'],
    [{ due: '2026-02-30' }, 'Choose a date that exists.'],
    [{ due: '31/12/2026' }, 'Choose a date that exists.'],
    [{ due: { $gt: '' } }, 'Choose a date that exists.'],
    [{ priority: 'urgent' }, 'Choose a priority: low, medium or high.'],
  ])('refuses %j', async (wrong, message) => {
    const { body } = await as(ada, 'post')
      .send({ ...milk, ...wrong })
      .expect(400);
    expect(body).toMatchObject({ code: 'INVALID_INPUT', message });
    const { id } = await add();
    await as(ada, 'patch', `/${id}`).send(wrong).expect(400);
  });

  it('cannot change who owns a task', async () => {
    const { id } = await add();
    await as(ada, 'patch', `/${id}`).send({ userId: eve, _id: 'mine' }).expect(200);
    expect(await list(eve)).toEqual([]);
    expect(await list()).toMatchObject([{ id }]);
  });
});

describe("another person's tasks", () => {
  it('are invisible and cannot be changed or deleted', async () => {
    const { id } = await add();
    expect(await list(eve)).toEqual([]);
    const change = await as(eve, 'patch', `/${id}`).send({ isDone: true }).expect(404);
    expect(change.body.code).toBe('TASK_NOT_FOUND');
    await as(eve, 'delete', `/${id}`).expect(404);
    expect(await list()).toMatchObject([{ id, isDone: false }]);
  });

  it('need a login', async () => {
    await request(app).get('/api/v1/tasks').expect(401);
    await request(app).post('/api/v1/tasks').send(milk).expect(401);
  });
});
