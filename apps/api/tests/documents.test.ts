import type { Document, FoundPieces, ReadResult } from '@assistant/contracts';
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
  createDocumentWorker,
  ReaderAwayError,
  type DocumentReader,
  type DocumentWorker,
} from '../src/modules/documents/document-worker.js';
import {
  createDocumentsRepository,
  type Job,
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

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let folder: string;
let app: Express;
let worker: DocumentWorker;
let reader: ReturnType<typeof fakeReader>;

beforeAll(async () => {
  database = await connectTestDatabase('documents');
});
beforeEach(async () => {
  await database.clear();
  folder = await mkdtemp(join(tmpdir(), 'nexora-test-'));
  reader = fakeReader();
  await build();
});
afterEach(async () => {
  await worker.stop();
  await rm(folder, { recursive: true });
});
afterAll(() => database?.close());

/** Builds everything again, as after a restart. The worker starts only when asked. */
async function build({ retryMs = 5 } = {}) {
  const records = createDocumentsRepository(database.db);
  const { removeQuotes } = createMessagesRepository(database.db);
  const files = createFileStore(folder);
  await files.prepare();
  worker = createDocumentWorker(records, files, reader, removeQuotes, silentLogger, {
    retryMs,
  });
  app = buildApp({
    auth: tokenIsUserId,
    documents: createDocumentsService(records, files, reader, worker, silentLogger),
  });
}

/** An AI service that does what the test says, and remembers the saved texts. */
function fakeReader() {
  const texts = new Map<string, string>();
  const reads: string[] = [];
  const prepared: Job[] = [];
  const searches: string[] = [];
  const found: FoundPieces['pieces'] = [];
  const state = { read: async (): Promise<ReadResult> => fine, isAway: false };
  const requireThere = () => {
    if (state.isAway) throw new ReaderAwayError('not there');
  };
  return {
    state,
    texts,
    reads,
    prepared,
    searches,
    found,
    prepare: async (job) => {
      requireThere();
      prepared.push(job);
    },
    progress: async (userId) => ({
      ...{ problem: null, model: 'embed', isPaused: false },
      documents: prepared
        .filter((job) => job.userId === userId)
        .map(({ id }) => ({ documentId: id, done: 4, total: 10, hasFailed: false })),
    }),
    search: async (userId, question) => {
      searches.push(`${userId} ${question}`);
      return { problem: null, model: 'embed', pieces: found };
    },
    read: async ({ id, userId }, stopped) => {
      requireThere();
      reads.push(id);
      const end = new Promise<never>((_resolve, reject) => {
        stopped.addEventListener('abort', () => reject(new Error('stopped')));
      });
      const result = await Promise.race([state.read(), end]);
      if (!result.problem) texts.set(`${userId} ${id}`, 'the text');
      return result;
    },
    text: async (userId, id, first) => {
      const text = texts.get(`${userId} ${id}`);
      return { total: 1, pages: text ? [{ number: first, text }] : [] };
    },
    deleteText: async (userId, id) => {
      requireThere();
      texts.delete(`${userId} ${id}`);
    },
  } satisfies DocumentReader & Record<string, unknown>;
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
const until = (status: Document['status']) =>
  waitFor(async () => (await listOf())[0]?.status === status);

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

describe('reading in the background', () => {
  it('goes from waiting to reading to ready', async () => {
    let finish = (_result: ReadResult) => {};
    reader.state.read = () => new Promise((resolve) => (finish = resolve));
    worker.start();
    const { id } = await add();
    await until('reading');
    expect((await as(ada, 'get', `/${id}/text`)).body.code).toBe('NOT_READY');
    finish(fine);
    await until('ready');
    expect(await listOf()).toMatchObject([
      { problem: null, pageCount: 3, emptyPages: 1 },
    ]);
    const { body } = await as(ada, 'get', `/${id}/text?first=2`).expect(200);
    expect(body).toEqual({ total: 1, pages: [{ number: 2, text: 'the text' }] });
    await as(ada, 'get', `/${id}/text?first=0`).expect(400);
  });

  it.each(['scanned', 'locked', 'damaged', 'too-many-pages'] as const)(
    'says when a file is %s',
    async (problem) => {
      reader.state.read = async () => ({ problem, pageCount: 0, emptyPages: 0 });
      worker.start();
      await add();
      await until('failed');
      expect((await listOf())[0]?.problem).toBe(problem);
      expect(reader.reads).toHaveLength(1); // Trying again would change nothing.
    },
  );

  it('gives up after three tries, and goes on with the next file', async () => {
    const bad = await add('bad.pdf');
    const good = await add('good.pdf');
    reader.state.read = async () => {
      if (reader.reads.at(-1) === bad.id) throw new Error('the connection broke');
      return fine;
    };
    worker.start();
    await waitFor(async () => (await listOf())[0]?.status === 'ready');
    expect((await listOf())[1]).toMatchObject({ status: 'failed', problem: 'gave-up' });
    expect(reader.reads).toEqual([bad.id, bad.id, bad.id, good.id]);
  });

  it('waits as long as it takes when the AI service is not running', async () => {
    reader.state.isAway = true;
    worker.start();
    await add();
    await new Promise((resolve) => setTimeout(resolve, 150)); // Far more than 3 tries.
    expect(['waiting', 'reading']).toContain((await listOf())[0]?.status);
    reader.state.isAway = false;
    await until('ready');
  });

  it('goes on after a restart in the middle of reading', async () => {
    reader.state.read = () => new Promise(() => {});
    worker.start();
    const { id } = await add();
    await until('reading');

    const cutId = randomUUID();
    // The computer goes off: nothing gets the chance to tidy up.
    const crashed = worker;
    await writeFile(join(folder, `${randomUUID()}.part`), 'half an upload');
    await writeFile(join(folder, 'notes.txt'), 'not ours');
    const cut = {
      userId: new ObjectId(ada),
      status: 'uploading',
      createdAt: new Date(0),
    };
    await writeFile(join(folder, cutId), 'a file, but its record was not opened yet');
    await database.db
      .collection<{ _id: string }>('documents')
      .insertOne({ _id: cutId, ...cut });
    expect(await listOf()).toHaveLength(1);
    reader.state.read = async () => fine;
    await build();
    worker.start();
    await until('ready');
    expect(reader.reads).toEqual([id, id]);
    await waitFor(async () => (await stored()).length === 2);
    expect((await stored()).sort()).toEqual([id, 'notes.txt'].sort());
    await crashed.stop();
    expect((await listOf())[0]?.status).toBe('ready');
  });

  it('puts the file back when the service is stopped in an orderly way', async () => {
    reader.state.read = () => new Promise(() => {});
    worker.start();
    await add();
    await until('reading');
    await worker.stop();
    expect((await listOf())[0]?.status).toBe('waiting');
    const record = await database.db.collection('documents').findOne();
    expect(record?.tries).toBe(0); // Updating Nexora is not the fault of the file.
  });

  it('does not try forever when a file brings everything down', async () => {
    await add();
    await database.db
      .collection('documents')
      .updateOne({}, { $set: { status: 'reading', tries: 3 } });
    worker.start();
    await until('failed');
    expect((await listOf())[0]?.problem).toBe('gave-up');
    expect(reader.reads).toEqual([]);
  });
});

describe('deleting', () => {
  it('removes the file, the record and the text', async () => {
    worker.start();
    const { id } = await add();
    await until('ready');
    expect(reader.texts.size).toBe(1);
    await as(ada, 'delete', `/${id}`).expect(204);
    expect(reader.texts.size).toBe(0);
    expect(await stored()).toEqual([]);
    expect(await database.db.collection('documents').countDocuments()).toBe(0);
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

  it('leaves nothing behind when the file is being read', async () => {
    let finish = (_result: ReadResult) => {};
    reader.state.read = () => new Promise((resolve) => (finish = resolve));
    worker.start();
    const { id } = await add();
    await until('reading');
    const answer = as(ada, 'delete', `/${id}`).then((response) => response.status);
    await waitFor(async () => (await listOf()).length === 0);
    finish(fine); // The reading saves its text after all.
    expect(await answer).toBe(204);
    expect(reader.texts.size).toBe(0);
    expect(await stored()).toEqual([]);
  });

  it('does not make the next file wait when a reading is stopped', async () => {
    let stopReading = () => {};
    reader.state.read = () =>
      new Promise((_resolve, reject) => {
        stopReading = () => reject(new Error('the AI service answered 409'));
      });
    await build({ retryMs: 60_000 });
    worker.start();
    const { id } = await add();
    await until('reading');
    await add('next.pdf');
    reader.deleteText = async () => stopReading();
    reader.state.read = async () => fine;
    await as(ada, 'delete', `/${id}`).expect(204);
    await until('ready');
  });

  it('finishes after a restart if the AI service was not there', async () => {
    const { id } = await add();
    reader.texts.set(`${ada} ${id}`, 'old text');
    reader.state.isAway = true;
    await as(ada, 'delete', `/${id}`).expect(204);
    expect(await listOf()).toEqual([]); // Gone for the person at once.
    expect(await stored()).toEqual([id]);

    reader.state.isAway = false;
    await build();
    worker.start();
    await waitFor(async () => (await stored()).length === 0);
    await waitFor(
      async () => (await database.db.collection('documents').countDocuments()) === 0,
    );
    expect(reader.texts.size).toBe(0);
    expect(reader.reads).toEqual([]);
  });
});

describe('searching', () => {
  const search = (question: unknown, user = ada) =>
    as(user, 'post', '/search').send({ question });

  it('has each ready file prepared once, with its name', async () => {
    worker.start();
    const { id } = await add('Lease.pdf');
    await waitFor(async () => reader.prepared.length === 1);
    expect(reader.prepared[0]).toMatchObject({ id, userId: ada, name: 'Lease.pdf' });
    await add('Second.pdf');
    await waitFor(async () => reader.prepared.length === 2);
    await worker.stop();
    await build();
    worker.start();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(reader.prepared).toHaveLength(2);
  });

  it('also prepares files from before there was a search', async () => {
    const { id } = await add();
    await database.db
      .collection('documents')
      .updateOne({}, { $set: { status: 'ready', pageCount: 1, emptyPages: 0 } });
    const before = await as(ada, 'get', '/progress').expect(200);
    expect(isProgress(before.body)).toBe(true);
    expect(before.body.documents).toEqual([
      { documentId: id, done: 0, total: null, hasFailed: false },
    ]);
    expect((await as(eve, 'get', '/progress')).body.documents).toEqual([]);
    reader.state.isAway = true; // The AI service starts later.
    worker.start();
    await new Promise((resolve) => setTimeout(resolve, 50));
    reader.state.isAway = false;
    await waitFor(async () => reader.prepared.length === 1);
    expect(reader.prepared[0]?.id).toBe(id);
    expect((await as(ada, 'get', '/progress')).body.documents[0].done).toBe(4);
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
    worker.start();
    const { id } = await add();
    await until('ready');
    expect(await listOf(eve)).toEqual([]);
    const answers = [
      await as(eve, 'get', `/${id}`),
      await as(eve, 'get', `/${id}/text`),
      await as(eve, 'delete', `/${id}`),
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
