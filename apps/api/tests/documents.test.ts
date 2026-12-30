import type {
  Document,
  DocumentJob,
  FoundPieces,
  JobReply,
  OrderedJob,
  ReadResult,
  ReportJob,
} from '@assistant/contracts';
import progressContract from '@assistant/contracts/schemas/search-progress.schema.json' with { type: 'json' };
import resultsContract from '@assistant/contracts/schemas/search-results.schema.json' with { type: 'json' };
import schema from '@assistant/contracts/schemas/document.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import { ObjectId } from 'mongodb';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createDocumentJobs,
  type DocumentJobs,
  type DocumentReader,
  type JobQueue,
} from '../src/modules/documents/document-jobs.js';
import {
  createDocumentsRepository,
  PAUSES_MS,
} from '../src/modules/documents/documents.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { createDocumentsService } from '../src/modules/documents/documents.service.js';
import { cleanName, MAX_FILE_BYTES } from '../src/modules/documents/file-content.js';
import { createFileStore } from '../src/modules/documents/file-store.js';
import { ada, eve, tokenIsUserId } from './chat-helpers.js';
import { buildApp, silentLogger } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const ajv = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: /^[0-9a-f-]{36}$/, 'date-time': (v: string) => !!Date.parse(v) },
});
const isDocument = ajv.compile(schema);
const isProgress = ajv.compile(progressContract);
const isResults = ajv.compile(resultsContract);

const PDF = Buffer.from('%PDF-1.7\nnot read by Node.js');
const fine: ReadResult = { problem: null, pageCount: 3, emptyPages: 1 };
const SECRET = 'the-secret-of-our-services';

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let folder: string;
let app: Express;
let jobs: DocumentJobs;
let reader: ReturnType<typeof fakeReader>;
let queue: ReturnType<typeof fakeQueue>;

beforeAll(async () => {
  database = await connectTestDatabase('documents');
});
beforeEach(async () => {
  await database.clear();
  folder = await mkdtemp(join(tmpdir(), 'nexora-test-'));
  reader = fakeReader();
  queue = fakeQueue();
  await build();
});
afterEach(async () => {
  await jobs.stop();
  await rm(folder, { recursive: true });
});
afterAll(() => database?.close());

/** Builds everything again, as after a restart. Ordering starts only when asked. */
async function build() {
  const records = createDocumentsRepository(database.db);
  const { removeQuotes } = createMessagesRepository(database.db);
  const files = createFileStore(folder);
  await files.prepare();
  const pauses = { retryMs: 5, idleMs: 20, graceMs: 300 };
  jobs = createDocumentJobs(
    ...([records, files, reader, queue, removeQuotes, silentLogger, pauses] as const),
  );
  app = buildApp({
    auth: tokenIsUserId,
    documents: createDocumentsService(records, files, reader, queue, jobs, silentLogger),
    jobs,
    serviceSecret: SECRET,
  });
}

/** An AI service that keeps texts, and remembers what it was asked. */
function fakeReader() {
  const texts = new Map<string, string>();
  const searches: string[] = [];
  const found: FoundPieces['pieces'] = [];
  const state = { isAway: false, done: new Map<string, number>() };
  return {
    ...{ state, texts, searches, found },
    progress: async () => ({
      ...{ model: 'embed', isPaused: false },
      documents: [...state.done].map(([documentId, done]) => ({
        ...{ documentId, done, total: 10 },
      })),
    }),
    search: async (userId, question) => {
      searches.push(`${userId} ${question}`);
      return { problem: null, model: 'embed', pieces: found };
    },
    text: async (userId, id, first) => {
      const text = texts.get(`${userId} ${id}`);
      return { total: 1, pages: text ? [{ number: first, text }] : [] };
    },
    deleteText: async (userId, id) => {
      if (state.isAway) throw new Error('not there');
      texts.delete(`${userId} ${id}`);
    },
  } satisfies DocumentReader & Record<string, unknown>;
}

/** Redis. The test itself is the worker, and takes the jobs out. */
function fakeQueue() {
  const state = { isRunning: true, model: 'embed' };
  const waiting: OrderedJob[] = [];
  const everything: OrderedJob[] = [];
  return {
    ...{ waiting, everything, switches: state },
    state: async () => ({
      ...{ isRedisRunning: state.isRunning, isWorkerRunning: state.isRunning },
      ...{ waiting: state.isRunning ? waiting.length : null, model: state.model },
      problem: null,
    }),
    order: async (orders) => {
      if (!state.isRunning) throw new Error('the AI service answered 503');
      waiting.push(...orders);
      everything.push(...orders);
    },
  } satisfies JobQueue & Record<string, unknown>;
}

const asWorker = (id: string, action: 'claim' | 'report', body: object, key = SECRET) =>
  request(app)
    .post(`/internal/jobs/${id}/${action}`)
    .set('authorization', `Bearer ${key}`)
    .send(body);
async function claim(id: string, model = 'embed'): Promise<DocumentJob | undefined> {
  const response = await asWorker(id, 'claim', { model });
  expect([200, 204]).toContain(response.status);
  return response.status === 200 ? (response.body as DocumentJob) : undefined;
}
async function report(
  job: DocumentJob,
  state: ReportJob['state'],
  more: Partial<ReportJob> = {},
): Promise<JobReply['order']> {
  const result = state === 'read' ? fine : null;
  const body = { token: job.token, state, hasProgress: false, model: 'embed', result };
  const response = await asWorker(job.documentId, 'report', { ...body, ...more });
  expect(response.status).toBe(200);
  return (response.body as JobReply).order;
}
/** Takes the next job out of the queue, as the worker does, and claims the document. */
async function nextJob(): Promise<DocumentJob> {
  let job: DocumentJob | undefined;
  await waitFor(async () => {
    const next = queue.waiting.shift();
    job = next && (await claim(next.documentId));
    return job;
  });
  return job!;
}
async function makeReady(): Promise<string> {
  const { id } = await add();
  const job = await claim(id);
  reader.texts.set(`${job!.userId} ${id}`, 'the text');
  expect(await report(job!, 'read')).toBe('go-on');
  return id;
}
interface Stored {
  _id: string;
  tries?: number;
  retryAt?: Date;
  lease?: { until: Date };
}
const recordOf = (id: string) =>
  database.db.collection<Stored>('documents').findOne({ _id: id });
const change = (id: string, fields: object) =>
  database.db
    .collection<{ _id: string }>('documents')
    .updateOne({ _id: id }, { $set: fields });
/** As if this much time had passed for this document. */
async function letTimePass(id: string) {
  const long = new Date(Date.now() - 1);
  const record = await recordOf(id);
  await change(id, {
    ...(record?.retryAt && { retryAt: long }),
    ...(record?.lease && { 'lease.until': long }),
  });
}

const as = (user: string, method: 'get' | 'post' | 'delete', path = '') =>
  request(app)[method](`/api/v1/documents${path}`).set('authorization', `Bearer ${user}`);
const upload = (name: string, content: Buffer | string, user = ada) =>
  as(user, 'post')
    .set('content-type', 'application/octet-stream')
    .set('x-file-name', encodeURIComponent(name))
    .send(Buffer.from(content));
const add = async (name = 'report.pdf', content: Buffer | string = PDF, user = ada) =>
  (await upload(name, content, user).expect(201)).body as Document;
const listOf = async (user = ada) =>
  (await as(user, 'get').expect(200)).body as Document[];
const stored = () => readdir(folder);

async function waitFor(check: () => Promise<unknown>): Promise<void> {
  for (let left = 200; left > 0; left--) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('waited too long');
}

describe('uploading', () => {
  it('stores the file under a random name, and lists it as waiting', async () => {
    const document = await add('Mietvertrag 2026.pdf');
    expect(isDocument(document)).toBe(true);
    expect(document).toMatchObject({
      ...{ name: 'Mietvertrag 2026.pdf', kind: 'pdf', status: 'waiting' },
      size: PDF.length,
    });
    expect(await stored()).toEqual([document.id]);
    expect(await readFile(join(folder, document.id))).toEqual(PDF);
    expect(await listOf()).toEqual([document]);
  });

  it.each([
    ['../../../etc/passwd.txt', 'passwd.txt'],
    ['C:\\Windows\\System32\\evil.md', 'evil.md'],
    ['/etc/shadow.txt', 'shadow.txt'],
    ['a\0b\r\nSet-Cookie: x.txt', 'abSet-Cookie: x.txt'],
    ['invoice\u202etxt.fdp.txt', 'invoicetxt.fdp.txt'],
    ['<img src=x onerror=alert(1)>.txt', '<img src=x onerror=alert(1)>.txt'],
    ['日本語 📄.txt', '日本語 📄.txt'],
  ])('uses the name %j only as a label', async (name, label) => {
    const document = await add(name, 'Hello');
    expect(document.name).toBe(label);
    expect(await stored()).toEqual([document.id]);
  });

  it('shortens a long name, but keeps its ending', () => {
    const name = cleanName(`${'📄'.repeat(300)}.pdf`);
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name).toMatch(/📄….pdf$/u);
    expect(cleanName('///')).toBe('Unnamed');
  });

  it.each([
    ['program.exe', 'MZ', 'WRONG_FILE_TYPE'],
    ['no-ending', 'Hello', 'WRONG_FILE_TYPE'],
    ['report.pdf.exe', PDF, 'WRONG_FILE_TYPE'],
    ['fake.pdf', 'MZ this is a program', 'NOT_A_PDF'],
    ['fake.txt', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1]), 'NOT_A_TEXT'],
    ['old.txt', Buffer.from('caf\xe9', 'latin1'), 'NOT_A_TEXT'],
    ['nul.md', 'a\0b', 'NOT_A_TEXT'],
    ['half-a-letter.txt', Buffer.from([0x61, 0xc3]), 'NOT_A_TEXT'],
    ['pdf-inside.txt', PDF, 'NOT_A_TEXT'],
  ])('refuses %s because of what is inside', async (name, content, code) => {
    const response = await upload(name, content);
    expect([response.status, response.body.code]).toEqual([415, code]);
    expect(await stored()).toEqual([]);
    expect(await listOf()).toEqual([]);
  });

  it('refuses an empty file, and a name that is not valid', async () => {
    expect((await upload('a.txt', '')).body.code).toBe('EMPTY_FILE');
    const response = await as(ada, 'post').set('x-file-name', '%E0%A4%A').send('x');
    expect(response.status).toBe(400);
  });

  it('accepts exactly 20 MB, and not one byte more', async () => {
    const big = Buffer.alloc(MAX_FILE_BYTES + 1, 'a');
    expect((await upload('a.txt', big)).body.code).toBe('FILE_TOO_BIG');
    expect(await stored()).toEqual([]);
    await add('a.txt', big.subarray(1));
  });

  it('counts the bytes itself when the browser does not say how many', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    let sent = 0;
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/documents`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ada}`, 'x-file-name': 'a.txt' },
      body: new ReadableStream({
        pull: (controller) => {
          sent += 1024 ** 2;
          if (sent > 25 * 1024 ** 2) controller.close();
          else controller.enqueue(new Uint8Array(1024 ** 2).fill(97));
        },
      }),
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(413);
    expect(await stored()).toEqual([]);
    server.close();
  });

  it('keeps nothing of an upload that breaks off', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const socket = connect(port, '127.0.0.1');
    socket.write(
      `POST /api/v1/documents HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${ada}\r\n` +
        'x-file-name: a.txt\r\ncontent-length: 1000\r\n\r\nonly the beginning',
    );
    await waitFor(async () => (await stored()).length === 1);
    expect((await upload('b.txt', 'Hello')).body.code).toBe('ALREADY_UPLOADING');
    socket.destroy();
    await waitFor(async () => (await stored()).length === 0);
    await add('b.txt', 'Hello'); // The next upload is not blocked.
    server.close();
  });

  it('keeps to 100 files and 1 GB for each person', async () => {
    const records = database.db.collection('documents');
    const other = (size: number) => ({
      ...{ userId: new ObjectId(ada), status: 'ready', size, createdAt: new Date() },
    });
    await records.insertOne(other(1024 ** 3 - 3));
    expect((await upload('a.txt', 'Hello')).body.code).toBe('NO_ROOM');
    await add('a.txt', 'abc');
    await add('a.txt', 'Hello', eve);
    await database.clear();
    await records.insertMany(Array.from({ length: 100 }, () => other(1)));
    expect((await upload('a.txt', 'Hello')).body.code).toBe('TOO_MANY_FILES');
  });
});

describe('jobs', () => {
  it('goes from waiting to reading to ready to searchable', async () => {
    jobs.start();
    const { id } = await add('Lease.pdf');
    const reading = await nextJob();
    expect(reading).toEqual({
      ...{ documentId: id, userId: ada, kind: 'pdf', title: 'Lease.pdf', step: 'read' },
      token: expect.any(String),
    });
    expect((await listOf())[0]?.status).toBe('reading');
    expect((await as(ada, 'get', `/${id}/text`)).body.code).toBe('NOT_READY');
    reader.texts.set(`${ada} ${id}`, 'the text');
    expect(await report(reading, 'read')).toBe('go-on');
    expect(await listOf()).toMatchObject([
      { status: 'ready', problem: null, pageCount: 3, emptyPages: 1 },
    ]);
    const { body } = await as(ada, 'get', `/${id}/text?first=2`).expect(200);
    expect(body).toEqual({ total: 1, pages: [{ number: 2, text: 'the text' }] });
    await as(ada, 'get', `/${id}/text?first=0`).expect(400);

    const preparing = await nextJob();
    expect(preparing.step).toBe('prepare');
    await report(preparing, 'prepared');
    expect((await as(ada, 'get', '/progress')).body.documents).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(queue.waiting).toEqual([]);
    // Nothing but IDs has been in the queue.
    expect(queue.everything).toEqual([
      { documentId: id, step: 'read' },
      { documentId: id, step: 'prepare' },
    ]);
  });

  it.each(['scanned', 'locked', 'damaged', 'too-many-pages'] as const)(
    'says when a file is %s, and does not try again',
    async (problem) => {
      const { id } = await add();
      const job = await claim(id);
      await report(job!, 'read', { result: { problem, pageCount: 0, emptyPages: 0 } });
      expect(await listOf()).toMatchObject([{ status: 'failed', problem }]);
      expect(await claim(id)).toBeUndefined();
      const { body } = await as(ada, 'post', `/${id}/retry`).expect(409);
      expect(body.code).toBe('NO_RETRY');
    },
  );

  it('gives a document to one job only', async () => {
    const { id } = await add();
    const claims = await Promise.all([claim(id), claim(id), claim(id)]);
    expect(claims.filter((one) => one !== undefined)).toHaveLength(1);
    const [job] = claims.filter((one) => one !== undefined);
    await report(job!, 'read');
    // The same job once more, for example after Redis has delivered it twice.
    const token = randomUUID();
    expect(await report({ ...job!, token }, 'failed')).toBe('lost');
    expect(await report(job!, 'failed')).toBe('lost');
    expect((await listOf())[0]?.status).toBe('ready');
  });

  it('goes on when the worker dies in the middle', async () => {
    jobs.start();
    const { id } = await add();
    const dead = await nextJob();
    expect(await report(dead, 'working')).toBe('go-on');
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(queue.waiting).toEqual([]); // It may still be alive.
    await letTimePass(id);
    const next = await nextJob();
    expect(next.documentId).toBe(id);
    expect(await report(dead, 'read')).toBe('lost'); // It was only asleep.
    expect((await listOf())[0]?.status).toBe('reading');
    await report(next, 'read');
    expect((await listOf())[0]?.status).toBe('ready');
  });

  it('keeps a document for a worker that slept, if nobody else took it', async () => {
    const { id } = await add();
    const job = await claim(id);
    await letTimePass(id);
    expect(await report(job!, 'working')).toBe('go-on');
    expect(await claim(id)).toBeUndefined();
  });

  it('tries again with growing pauses, and then gives up', async () => {
    const { id } = await add();
    for (const pause of PAUSES_MS) {
      const before = Date.now();
      const job = await claim(id);
      await report(job!, 'failed');
      const { retryAt } = (await recordOf(id))!;
      const seconds = Math.round((retryAt!.getTime() - before) / 1000);
      expect(seconds).toBe(pause / 1000);
      expect(await claim(id)).toBeUndefined(); // Not yet.
      await letTimePass(id);
    }
    await report((await claim(id))!, 'failed');
    expect(await listOf()).toMatchObject([{ status: 'failed', problem: 'gave-up' }]);
    expect(await claim(id)).toBeUndefined();
    expect([...PAUSES_MS].sort((a, b) => a - b)).toEqual(PAUSES_MS);

    await as(eve, 'post', `/${id}/retry`).expect(404);
    const { body } = await as(ada, 'post', `/${id}/retry`).expect(200);
    expect(body).toMatchObject({ status: 'waiting', problem: null });
    await as(ada, 'post', `/${id}/retry`).expect(409);
    await report((await claim(id))!, 'read');
    expect((await listOf())[0]?.status).toBe('ready');
  });

  it('does not try forever when a file brings the worker down', async () => {
    const { id } = await add();
    for (let tries = 0; tries <= PAUSES_MS.length; tries++) {
      expect(await claim(id)).toBeDefined();
      await letTimePass(id);
    }
    expect(await claim(id)).toBeUndefined();
    expect(await listOf()).toMatchObject([{ status: 'failed', problem: 'gave-up' }]);
  });

  it('says when a file cannot be prepared, and can try that again', async () => {
    const id = await makeReady();
    for (let tries = 0; tries <= PAUSES_MS.length; tries++) {
      await letTimePass(id);
      await report((await claim(id))!, 'failed');
    }
    const progress = async () => (await as(ada, 'get', '/progress')).body.documents;
    expect(await progress()).toMatchObject([{ documentId: id, hasFailed: true }]);
    expect(await claim(id)).toBeUndefined();
    await as(ada, 'post', `/${id}/retry`).expect(200);
    expect(await progress()).toMatchObject([{ documentId: id, hasFailed: false }]);
    expect((await claim(id))?.step).toBe('prepare');
  });

  it('counts from the start again after some progress', async () => {
    const id = await makeReady();
    for (let round = 0; round < 10; round++) {
      const job = await claim(id);
      expect(await report(job!, 'working', { hasProgress: true })).toBe('go-on');
      await letTimePass(id); // The laptop is switched off, every day.
    }
    const job = await claim(id);
    await report(job!, 'failed', { hasProgress: true });
    expect((await recordOf(id))?.tries).toBe(1);
  });

  it('waits as long as it takes when Ollama is off', async () => {
    const id = await makeReady();
    for (let round = 0; round < 10; round++) {
      await report((await claim(id))!, 'away');
      expect(await claim(id)).toBeUndefined();
      await letTimePass(id);
    }
    await report((await claim(id))!, 'prepared');
    expect((await as(ada, 'get', '/progress')).body.documents).toEqual([]);
  });

  it('puts everything into the queue again when Redis has lost it', async () => {
    jobs.start();
    const first = await add('first.pdf');
    const second = await add('second.pdf');
    await waitFor(async () => queue.waiting.length === 2);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(queue.waiting).toHaveLength(2); // Each of them only once.
    queue.waiting.length = 0;
    await waitFor(async () => queue.waiting.length === 2);
    expect(queue.waiting.map(({ documentId }) => documentId)).toEqual([
      first.id,
      second.id,
    ]);
  });

  it('orders a new file again if only its job got lost', async () => {
    const { id } = await add();
    await change(id, { orderedAt: new Date() });
    queue.waiting.push({ documentId: randomUUID(), step: 'prepare' });
    jobs.start();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(queue.waiting).toHaveLength(1);
    await change(id, { orderedAt: new Date(Date.now() - 200_000) });
    await waitFor(async () => queue.waiting.length === 2);
  });

  it('takes files while Redis is off, and reads them later', async () => {
    queue.switches.isRunning = false;
    jobs.start();
    const { id } = await add();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await listOf())[0]?.status).toBe('waiting');
    await as(ada, 'delete', `/${(await add('b.pdf')).id}`).expect(204);
    queue.switches.isRunning = true;
    expect((await nextJob()).documentId).toBe(id);
  });

  it('lets a new file go before a big one', async () => {
    const big = await makeReady();
    const job = await claim(big);
    expect(await report(job!, 'working')).toBe('go-on');
    const { id } = await add('small.pdf');
    expect(await report(job!, 'working')).toBe('pause');
    await report(job!, 'paused', { hasProgress: true });
    const small = await claim(id);
    expect(await report(small!, 'working')).toBe('go-on');
    expect((await claim(big))?.step).toBe('prepare'); // It goes on without a pause.
  });

  it('prepares everything again for another model', async () => {
    const id = await makeReady();
    await report((await claim(id))!, 'prepared');
    expect(await claim(id)).toBeUndefined();
    queue.switches.model = 'better';
    jobs.start();
    await waitFor(async () => queue.waiting.length === 1);
    expect((await claim(id, 'better'))?.step).toBe('prepare');
  });

  it('goes on with documents from the last version', async () => {
    const [reading, ready] = [await add('a.pdf'), await add('b.pdf')];
    await change(reading.id, { status: 'reading', tries: 3 });
    const more = { isPrepared: true, tries: 3, pageCount: 1, emptyPages: 0 };
    await change(ready.id, { status: 'ready', ...more });
    jobs.start();
    const [first, second] = [await nextJob(), await nextJob()];
    expect([first.step, second.step]).toEqual(['read', 'prepare']);
    await report(first, 'read');
    await report(second, 'prepared');
    expect((await listOf()).map(({ status }) => status)).toEqual(['ready', 'ready']);
  });

  it('tidies up uploads that were cut off, and leaves other files alone', async () => {
    const { id } = await add();
    const cutId = randomUUID();
    await writeFile(join(folder, `${randomUUID()}.part`), 'half an upload');
    await writeFile(join(folder, 'notes.txt'), 'not ours');
    await writeFile(join(folder, cutId), 'a file, but its record was not opened yet');
    const cut = {
      userId: new ObjectId(ada),
      status: 'uploading',
      createdAt: new Date(0),
    };
    await database.db.collection<Stored>('documents').insertOne({ _id: cutId, ...cut });
    await build();
    jobs.start();
    await waitFor(async () => (await stored()).length === 2);
    expect((await stored()).sort()).toEqual([id, 'notes.txt'].sort());
  });

  it('listens only to our own worker', async () => {
    const { id } = await add();
    await asWorker(id, 'claim', { model: 'embed' }, 'wrong').expect(401);
    await request(app).post(`/internal/jobs/${id}/claim`).expect(401);
    await as(ada, 'post', `/${id}/claim`).expect(404);
    await asWorker('not-an-id', 'claim', { model: 'embed' }).expect(400);
    const job = await claim(id);
    const bad = { token: job!.token, state: 'read', hasProgress: false, model: 'embed' };
    await asWorker(id, 'report', { ...bad, result: null }).expect(400);
    await asWorker(id, 'report', { ...bad, result: fine, userId: eve }).expect(400);
    expect((await listOf())[0]?.status).toBe('reading');
  });
});

describe('deleting', () => {
  it('removes the file, the record and the text', async () => {
    const id = await makeReady();
    expect(reader.texts.size).toBe(1);
    await as(ada, 'delete', `/${id}`).expect(204);
    expect(reader.texts.size).toBe(0);
    expect(await stored()).toEqual([]);
    expect(await recordOf(id)).toBeNull();
    expect(await claim(id)).toBeUndefined(); // Its job is still in the queue.
    await as(ada, 'delete', `/${id}`).expect(404);
  });

  it('removes the quotes from saved answers', async () => {
    const messages = createMessagesRepository(database.db);
    const { id } = await add();
    const chat = randomUUID();
    await messages.add(ada, chat, {
      ...{ id: randomUUID(), role: 'assistant', content: 'It is 54 [1].' },
      ...{ isCutOff: false, isStopped: false, tools: [], createdAt: new Date() },
      sources: [
        {
          ...{ number: 1, documentId: id, page: 3, name: 'a.pdf', kind: 'pdf' },
          ...{ quote: 'It costs 54 euros.', isDeleted: false },
        },
      ],
    });
    await as(eve, 'delete', `/${id}`).expect(404);
    expect((await messages.list(ada, chat))[0]?.sources[0]?.isDeleted).toBe(false);
    await as(ada, 'delete', `/${id}`).expect(204);
    const [answer] = await messages.list(ada, chat);
    expect(answer?.sources).toMatchObject([{ quote: null, isDeleted: true }]);
  });

  it('leaves nothing behind when the worker has the file', async () => {
    jobs.start();
    const { id } = await add();
    const job = await nextJob();
    await as(ada, 'delete', `/${id}`).expect(204);
    expect(await listOf()).toEqual([]); // Gone for the person at once.
    expect(await stored()).toEqual([]);
    reader.texts.set(`${ada} ${id}`, 'saved just afterwards');
    expect(await report(job, 'working')).toBe('gone');
    expect(await report(job, 'read')).toBe('gone');
    await waitFor(async () => (await recordOf(id)) === null);
    expect(reader.texts.size).toBe(0);
    expect(await report(job, 'read')).toBe('gone');
  });

  it('leaves nothing behind when the worker died with the file', async () => {
    jobs.start();
    const { id } = await add();
    await nextJob();
    await as(ada, 'delete', `/${id}`).expect(204);
    reader.texts.set(`${ada} ${id}`, 'saved just afterwards');
    await letTimePass(id);
    await waitFor(async () => (await recordOf(id)) === null);
    expect(reader.texts.size).toBe(0);
  });

  it('finishes after a restart if the AI service was not there', async () => {
    const { id } = await add();
    reader.texts.set(`${ada} ${id}`, 'old text');
    reader.state.isAway = true;
    await as(ada, 'delete', `/${id}`).expect(204);
    expect(await listOf()).toEqual([]);
    expect(await stored()).toEqual([id]);
    reader.state.isAway = false;
    await build();
    jobs.start();
    await waitFor(async () => (await recordOf(id)) === null);
    expect(await stored()).toEqual([]);
    expect(reader.texts.size).toBe(0);
    expect(queue.everything).toEqual([]);
  });
});

describe('searching', () => {
  const search = (question: unknown, user = ada) =>
    as(user, 'post', '/search').send({ question });

  it('shows how far each file is', async () => {
    const id = await makeReady();
    const before = await as(ada, 'get', '/progress').expect(200);
    expect(isProgress(before.body)).toBe(true);
    expect(before.body.documents).toEqual([
      { documentId: id, done: 0, total: null, hasFailed: false },
    ]);
    expect((await as(eve, 'get', '/progress')).body.documents).toEqual([]);
    queue.switches.isRunning = false;
    expect((await as(ada, 'get', '/progress')).body.isQueueWorking).toBe(false);
    reader.state.done.set(id, 4);
    expect((await as(ada, 'get', '/progress')).body.documents).toEqual([
      { documentId: id, done: 4, total: 10, hasFailed: false },
    ]);
  });

  it('gives the pieces with name and page', async () => {
    const { id } = await add('Lease.pdf');
    reader.found.push({ documentId: id, page: 7, text: 'The rent is due.' });
    const { body } = await search('  When is the rent due? ').expect(200);
    expect(isResults(body)).toBe(true);
    const result = { documentId: id, name: 'Lease.pdf', kind: 'pdf', page: 7 };
    expect(body.results).toEqual([{ ...result, text: 'The rent is due.' }]);
    expect(reader.searches).toEqual([`${ada} When is the rent due?`]);
  });

  it('never shows a file of another person or a deleted one', async () => {
    const { id } = await add('Lease.pdf');
    reader.found.push({ documentId: id, page: 1, text: 'secret' });
    expect((await search('rent', eve)).body.results).toEqual([]);
    expect(reader.searches).toEqual([`${eve} rent`]);
    reader.state.isAway = true; // So the pieces are still there for a moment.
    await as(ada, 'delete', `/${id}`).expect(204);
    expect((await search('rent')).body.results).toEqual([]);
  });

  it.each(['', '  ', 'x'.repeat(301), 5, undefined])('refuses %j', async (question) => {
    await search(question).expect(400);
    expect(reader.searches).toEqual([]);
  });

  it('needs a login', async () => {
    await request(app)
      .post('/api/v1/documents/search')
      .send({ question: 'a' })
      .expect(401);
    await request(app).get('/api/v1/documents/progress').expect(401);
  });
});

describe("another person's documents", () => {
  it('look as if they do not exist', async () => {
    const id = await makeReady();
    expect(await listOf(eve)).toEqual([]);
    const answers = [
      await as(eve, 'get', `/${id}`),
      await as(eve, 'get', `/${id}/text`),
      await as(eve, 'delete', `/${id}`),
      await as(eve, 'post', `/${id}/retry`),
      await as(ada, 'get', `/${randomUUID()}`),
      await as(ada, 'get', '/..%2f..%2fetc%2fpasswd'),
    ];
    for (const { status, body } of answers) {
      expect([status, body.code]).toEqual([404, 'DOCUMENT_NOT_FOUND']);
    }
    expect(await stored()).toEqual([id]);
    expect(reader.texts.size).toBe(1);
  });

  it('need a login, before any byte is stored', async () => {
    for (const method of ['get', 'post'] as const) {
      await request(app)[method]('/api/v1/documents').expect(401);
    }
    expect(await stored()).toEqual([]);
  });
});

it('refuses to make a path from anything but a random ID', async () => {
  const files = createFileStore(folder);
  for (const id of ['../outside', '', '.', `${randomUUID()}/..`]) {
    await expect(files.remove(id)).rejects.toThrow('not the ID');
    await expect(files.keep(id)).rejects.toThrow('not the ID');
  }
});
