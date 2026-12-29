import type { Memory } from '@assistant/contracts';
import memorySchema from '@assistant/contracts/schemas/memory.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMemoriesRepository } from '../src/modules/memories/memories.repository.js';
import {
  createMemoriesService,
  MEMORY_LIMIT,
} from '../src/modules/memories/memories.service.js';
import { ada, eve, tokenIsUserId, type Method } from './chat-helpers.js';
import { buildApp } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;
let logs = '';

beforeAll(async () => {
  database = await connectTestDatabase('memories');
  const memories = createMemoriesService(
    createMemoriesRepository(database.db),
    async () => {},
  );
  const logger = pino({ level: 'trace' }, { write: (line: string) => (logs += line) });
  app = buildApp({ auth: tokenIsUserId, memories, logger });
});
beforeEach(() => database.clear());
afterAll(() => database?.close());

const formats = { uuid: /^[0-9a-f-]{36}$/, 'date-time': /^\d{4}-\d\d-\d\dT[\d:.]+Z$/ };
const isMemory = new Ajv2020({ formats, allowUnionTypes: true }).compile(memorySchema);

const as = (user: string, method: Method, path = '') =>
  request(app)[method](`/api/v1/memories${path}`).set('authorization', `Bearer ${user}`);
const goal = { text: 'I am preparing for interviews', type: 'goal' } as const;
const add = async (memory: object = {}, user = ada): Promise<Memory> =>
  (
    await as(user, 'post')
      .send({ ...goal, ...memory })
      .expect(201)
  ).body as Memory;
const list = async (user = ada): Promise<Memory[]> =>
  (await as(user, 'get').expect(200)).body as Memory[];
const change = async (id: string, changes: object): Promise<Memory> =>
  (await as(ada, 'patch', `/${id}`).send(changes).expect(200)).body as Memory;
const turn = (isOn: boolean, user = ada) =>
  as(user, 'patch', '/settings').send({ isOn }).expect(200);
const rows = () => database.db.collection('memories').countDocuments({});

describe('a person with memories', () => {
  it('adds, edits and deletes one, and nothing stays in the database', async () => {
    const memory = await add({ text: '  I am preparing for interviews ' });
    expect(isMemory(memory)).toBe(true);
    expect(memory).toMatchObject({ ...goal, isPaused: false, changedAt: null });

    const edited = await change(memory.id, { text: 'I like tea', type: 'preference' });
    expect(isMemory(edited)).toBe(true);
    expect(edited).toMatchObject({ text: 'I like tea', type: 'preference' });
    expect(edited.createdAt).toBe(memory.createdAt);
    expect(edited.changedAt).not.toBeNull();
    expect(await list()).toEqual([edited]);

    await as(ada, 'delete', `/${memory.id}`).expect(204);
    expect(await rows()).toBe(0);
    await as(ada, 'delete', `/${memory.id}`).expect(404);
  });

  it('sees the newest first', async () => {
    await add({ text: 'first' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await add({ text: 'second' });
    expect((await list()).map(({ text }) => text)).toEqual(['second', 'first']);
  });

  it('pauses one, which is not an edit', async () => {
    const { id } = await add();
    const paused = await change(id, { isPaused: true });
    expect(paused).toMatchObject({ isPaused: true, changedAt: null });
    expect(await list()).toEqual([paused]);
    expect((await change(id, { isPaused: false })).isPaused).toBe(false);
  });

  it.each([
    [{ text: '   ' }, 'Write what Nexora should remember.'],
    [{ text: { $gt: '' } }, 'Write what Nexora should remember.'],
    [
      { text: 'x'.repeat(301) },
      'Use at most 300 characters. One memory is one short fact.',
    ],
    [{ type: 'secret' }, 'Choose a type: about me, preference, goal or project.'],
  ])('refuses %j', async (wrong, message) => {
    const { body } = await as(ada, 'post')
      .send({ ...goal, ...wrong })
      .expect(400);
    expect(body).toMatchObject({ code: 'INVALID_INPUT', message });
    const { id } = await add({ text: 'x'.repeat(300) });
    await as(ada, 'patch', `/${id}`).send(wrong).expect(400);
    await as(ada, 'patch', `/${id}`).send({}).expect(400);
  });

  it('may have 200, even when many are added at once', async () => {
    const { ObjectId } = await import('mongodb');
    const userId = new ObjectId(ada);
    await database.db.collection('memories').insertMany(
      Array.from({ length: MEMORY_LIMIT - 1 }, () => ({
        ...{ ...goal, userId, isPaused: true },
        ...{ createdAt: new Date(), changedAt: null },
      })),
    );
    await Promise.all(Array.from({ length: 5 }, () => as(ada, 'post').send(goal)));
    expect(await rows()).toBeLessThanOrEqual(MEMORY_LIMIT);
    while ((await rows()) < MEMORY_LIMIT) await add();
    const { body } = await as(ada, 'post').send(goal).expect(409);
    expect(body.code).toBe('TOO_MANY_MEMORIES');
    expect(await rows()).toBe(MEMORY_LIMIT);
    await add({}, eve); // Someone else still has room.
  });
});

describe('a secret', () => {
  it('is refused with a reason, and is neither saved, repeated nor logged', async () => {
    const { id } = await add();
    logs = '';
    const secret = { text: 'My password is hunter2' };
    for (const { body } of [
      await as(ada, 'post')
        .send({ ...goal, ...secret })
        .expect(400),
      await as(ada, 'patch', `/${id}`).send(secret).expect(400),
    ]) {
      expect(body.code).toBe('LOOKS_LIKE_A_SECRET');
      expect(body.message).toContain('a password');
      expect(JSON.stringify(body)).not.toContain('hunter2');
    }
    expect(await list()).toMatchObject([goal]);
    expect(logs).toContain('/api/v1/memories');
    expect(logs).not.toMatch(/hunter2|interviews/);
  });
});

describe('the switch', () => {
  it('stops every change, but not seeing and deleting', async () => {
    const one = await add();
    await add();
    expect((await as(ada, 'get', '/settings').expect(200)).body).toEqual({ isOn: true });
    await turn(false);
    expect((await as(ada, 'get', '/settings').expect(200)).body).toEqual({ isOn: false });

    for (const refused of [
      await as(ada, 'post').send(goal).expect(409),
      await as(ada, 'patch', `/${one.id}`).send({ text: 'new' }).expect(409),
      await as(ada, 'patch', `/${one.id}`).send({ isPaused: true }).expect(409),
    ]) {
      expect(refused.body.code).toBe('MEMORY_OFF');
    }
    expect(await list()).toHaveLength(2);
    expect(await list()).toContainEqual(one);
    await as(ada, 'delete', `/${one.id}`).expect(204);
    await as(ada, 'post', '/delete-all').expect(204);
    expect(await rows()).toBe(0);

    await turn(true);
    await add();
  });

  it('belongs to one person, and takes only yes or no', async () => {
    await turn(false);
    await add({}, eve);
    await as(ada, 'patch', '/settings').send({ isOn: 'yes' }).expect(400);
  });
});

describe('delete all', () => {
  it("removes every memory of this person, and nobody else's", async () => {
    await add();
    const { id } = await add();
    await change(id, { isPaused: true });
    await add({}, eve);
    await as(ada, 'post', '/delete-all').expect(204);
    expect(await list()).toEqual([]);
    expect(await list(eve)).toHaveLength(1);
    expect(await rows()).toBe(1);
  });

  it('does not happen when a program forgets the ID', async () => {
    await add();
    await as(ada, 'delete').expect(404);
    await as(ada, 'delete', '/').expect(404);
    expect(await rows()).toBe(1);
  });
});

describe("another person's memories", () => {
  it('are invisible and cannot be changed or deleted', async () => {
    const memory = await add();
    expect(await list(eve)).toEqual([]);
    const path = `/${memory.id}`;
    const { body } = await as(eve, 'patch', path).send({ isPaused: true }).expect(404);
    expect(body.code).toBe('MEMORY_NOT_FOUND');
    await as(eve, 'delete', path).expect(404);
    await as(ada, 'patch', path).send({ isPaused: false, userId: eve, _id: 'x' });
    expect(await list(eve)).toEqual([]);
    expect(await list()).toEqual([memory]);
  });

  it('need a login', async () => {
    for (const [method, path] of [
      ['get', ''],
      ['post', ''],
      ['post', '/delete-all'],
      ['get', '/settings'],
      ['patch', '/settings'],
      ['patch', '/x'],
      ['delete', '/x'],
    ] as const) {
      await request(app)[method](`/api/v1/memories${path}`).expect(401);
    }
  });
});
