import type { DueReminders, Reminder, Task } from '@assistant/contracts';
import dueSchema from '@assistant/contracts/schemas/due-reminders.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRemindersService } from '../src/modules/reminders/reminders.service.js';
import { ringNow, startReminder } from '../src/modules/reminders/schedule.js';
import {
  createTasksRepository,
  type TasksRepository,
} from '../src/modules/tasks/tasks.repository.js';
import { createTasksService } from '../src/modules/tasks/tasks.service.js';
import { addDays, wallClock } from '../src/shared/zoned-time.js';
import { ada, eve, tokenIsUserId } from './chat-helpers.js';
import { buildApp, noPlans } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const SECRET = 'only-for-tests';
const isDueList = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: true, 'date-time': true },
}).compile(dueSchema);

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let tasks: TasksRepository;
let app: Express;
let now: Date;
/** A start after the computer was off: nothing is left but the database. */
const startAgain = () => {
  tasks = createTasksRepository(database.db);
  app = buildApp({
    auth: tokenIsUserId,
    tasks: createTasksService(tasks, noPlans),
    reminders: createRemindersService(tasks, () => now),
    serviceSecret: SECRET,
  });
};

beforeAll(async () => {
  database = await connectTestDatabase('reminders');
});
beforeEach(async () => {
  await database.clear();
  now = new Date('2030-01-01T00:00:00Z'); // A Tuesday.
  startAgain();
});
afterAll(() => database?.close());

const nine: Reminder = {
  ...{ day: '2030-01-01', time: '09:00', timeZone: 'UTC', weekdays: [] },
};
const daily = { ...nine, weekdays: [1, 2, 3, 4, 5, 6, 7] };
const at = (time: string) => (now = new Date(`2030-01-${time}Z`));

async function put(title: string, reminder = nine, user = ada): Promise<string> {
  const schedule = startReminder(reminder, now);
  const task = { title, due: null, priority: 'medium' } as const;
  return (await tasks.add(user, task, undefined, schedule))!.id;
}
const worker = (secret = SECRET) =>
  request(app).post('/internal/reminders/due').set('authorization', `Bearer ${secret}`);
const bell = async (user = ada): Promise<DueReminders> => {
  const { body } = await request(app)
    .get('/api/v1/reminders')
    .set('authorization', `Bearer ${user}`)
    .expect(200);
  expect(isDueList(body), JSON.stringify(isDueList.errors)).toBe(true);
  return body as DueReminders;
};
const press = async (id: string, action: string, user = ada): Promise<DueReminders> =>
  (
    await request(app)
      .post(`/api/v1/reminders/${id}/answer`)
      .set('authorization', `Bearer ${user}`)
      .send({ action })
      .expect(200)
  ).body as DueReminders;
const list = (user = ada) => tasks.list(user);

describe('what is due', () => {
  it('comes at its time and not before', async () => {
    await put('Practise SQL');
    at('01T08:59:59');
    await worker().expect(204);
    expect(await bell()).toEqual({ due: [], nextAt: '2030-01-01T09:00:00.000Z' });
    at('01T09:00:05');
    await worker().expect(204);
    expect(await bell()).toEqual({
      due: [
        {
          ...{ id: expect.any(String), title: 'Practise SQL', times: 1 },
          ...{ at: '2030-01-01T09:00:00.000Z', isMissed: false, isRepeating: false },
        },
      ],
      nextAt: null,
    });
  });

  it('comes once, however many look at the same moment', async () => {
    await put('Practise SQL', daily);
    at('01T09:00:00');
    const all = await Promise.all([
      ...[worker(), worker(), worker()],
      ...[bell(), bell(), bell()],
    ]);
    expect(all).toHaveLength(6);
    const first = (await bell()).due;
    expect(first).toMatchObject([{ times: 1 }]);
    await worker();
    expect((await bell()).due).toEqual(first);
  });

  it('comes without the worker, because the page looks for itself', async () => {
    await put('Practise SQL');
    at('01T09:00:00');
    expect((await bell()).due).toHaveLength(1);
  });

  it('shows after days off what was missed, once, and goes on', async () => {
    await put('Once');
    await put('Stretch', daily);
    at('05T12:00:00');
    startAgain();
    const { due, nextAt } = await bell();
    expect(due).toMatchObject([
      { title: 'Stretch', at: '2030-01-05T09:00:00.000Z', times: 5, isMissed: true },
      { title: 'Once', at: '2030-01-01T09:00:00.000Z', times: 1, isMissed: true },
    ]);
    expect(nextAt).toBe('2030-01-06T09:00:00.000Z');
    startAgain(); // Another restart shows the same ones, not new ones.
    await worker();
    expect((await bell()).due).toEqual(due);
  });

  it('is only for the worker, and tells it nothing', async () => {
    await worker('wrong').expect(401);
    const { body } = await worker().expect(204);
    expect(body).toEqual({});
  });
});

describe('the buttons', () => {
  const ring = async (reminder = nine) => {
    await put('Practise SQL', reminder);
    at('01T09:00:00');
    return (await bell()).due[0]!.id;
  };

  it('Done finishes the task, and its reminder is off', async () => {
    expect((await press(await ring(), 'done')).due).toEqual([]);
    const [task] = await list();
    expect(task).toMatchObject({ isDone: true });
    expect(task?.reminder).toBeUndefined();
  });

  it('Done on a repeating one is only for this time', async () => {
    const answer = await press(await ring(daily), 'done');
    expect(answer).toEqual({ due: [], nextAt: '2030-01-02T09:00:00.000Z' });
    expect(await list()).toMatchObject([{ isDone: false }]);
  });

  it('comes again 10 minutes later, or tomorrow', async () => {
    at('01T09:00:00');
    const id = await ring();
    at('01T09:03:00');
    expect((await press(id, 'later')).nextAt).toBe('2030-01-01T09:13:00.000Z');
    at('01T09:13:00');
    const [again] = (await bell()).due;
    expect(again!.id).not.toBe(id);
    expect((await press(again!.id, 'tomorrow')).nextAt).toBe('2030-01-02T09:00:00.000Z');
  });

  it('counts once when it is pressed in two tabs', async () => {
    const id = await ring();
    await Promise.all([press(id, 'later'), press(id, 'later'), press(id, 'later')]);
    at('01T09:05:00');
    // The old button in the other tab must not finish the task any more.
    expect((await press(id, 'done')).nextAt).toBe('2030-01-01T09:10:00.000Z');
    expect(await list()).toMatchObject([{ isDone: false }]);
  });

  it('refuses other buttons and IDs', async () => {
    const id = await ring();
    const post = (path: string, action: string) =>
      request(app)
        .post(`/api/v1/reminders/${path}/answer`)
        .set('authorization', `Bearer ${ada}`)
        .send({ action });
    await post(id, 'delete').expect(400);
    await post('1', 'done').expect(400);
  });
});

describe('another person', () => {
  it('neither sees nor answers a reminder', async () => {
    await put('Adas secret');
    at('01T09:00:00');
    const { due } = await bell();
    expect(await bell(eve)).toEqual({ due: [], nextAt: null });
    expect(await press(due[0]!.id, 'done', eve)).toEqual({ due: [], nextAt: null });
    expect((await bell()).due).toEqual(due);
  });

  it('needs a login', async () => {
    await request(app).get('/api/v1/reminders').expect(401);
  });
});

describe('the Tasks page', () => {
  const as = (method: 'post' | 'patch' | 'delete', path = '') =>
    request(app)[method](`/api/v1/tasks${path}`).set('authorization', `Bearer ${ada}`);
  // These go through the real clock.
  const day = addDays(wallClock(new Date(), 'Asia/Kolkata')[0], 1);
  const reminder = { day, time: '09:00', timeZone: 'Asia/Kolkata', weekdays: [] };
  const add = async (more: object = { reminder }): Promise<Task> =>
    (
      await as('post')
        .send({ title: 'Practise SQL', due: null, priority: 'medium', ...more })
        .expect(201)
    ).body as Task;

  it('sets, changes and takes away a reminder', async () => {
    const task = await add();
    expect(task).toMatchObject({
      reminder,
      remindsAt: new Date(`${day}T03:30:00Z`).toISOString(),
    });
    const renamed = await as('patch', `/${task.id}`).send({ title: 'SQL' }).expect(200);
    expect(renamed.body).toMatchObject({ title: 'SQL', reminder });
    const noon = { ...reminder, time: '12:00' };
    const moved = await as('patch', `/${task.id}`).send({ reminder: noon }).expect(200);
    expect(moved.body).toMatchObject({ reminder: noon });
    const off = await as('patch', `/${task.id}`).send({ reminder: null }).expect(200);
    expect(off.body).not.toHaveProperty('reminder');
    expect(off.body).not.toHaveProperty('remindsAt');
  });

  it('turns it off when the task is done, opened again or deleted', async () => {
    const task = await add();
    await as('patch', `/${task.id}`).send({ isDone: true }).expect(200);
    const opened = await as('patch', `/${task.id}`).send({ isDone: false }).expect(200);
    expect(opened.body).not.toHaveProperty('reminder');

    const other = await add();
    await as('delete', `/${other.id}`).expect(204);
    now = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await worker();
    expect(await bell()).toEqual({ due: [], nextAt: null });
  });

  it('does not come back when it is deleted or finished at the same moment', async () => {
    const id = await put('Practise SQL');
    at('01T09:00:00');
    const [found] = await tasks.dueReminders(now);
    await tasks.change(ada, id, { isDone: true });
    const after = ringNow(found!.reminder, now);
    expect(await tasks.replaceReminder(ada, id, found!.reminder, after)).toBe(false);
    await tasks.delete(ada, id);
    expect(await tasks.replaceReminder(ada, id, found!.reminder, after)).toBe(false);
    expect(await list()).toEqual([]);
  });

  it.each([
    [{ ...reminder, day: '2020-01-01' }, /still to come/],
    [{ ...reminder, day: '2027-02-30' }, /day that exists/],
    [{ ...reminder, time: '9:00' }, /Choose a time/],
    [{ ...reminder, time: '24:00' }, /Choose a time/],
    [{ ...reminder, timeZone: 'Mars/Base' }, /time zone/],
    [{ ...reminder, weekdays: [1, 1] }, /once/],
    [{ ...reminder, weekdays: [8] }, /./],
  ])('refuses %j', async (wrong, words) => {
    const { body } = await as('post')
      .send({ title: 'x', due: null, priority: 'low', reminder: wrong })
      .expect(400);
    expect(body.message).toMatch(words);
    expect(await list()).toEqual([]);
  });
});
