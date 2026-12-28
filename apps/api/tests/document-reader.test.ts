import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { createDocumentReader } from '../src/clients/document-reader.js';
import { ReaderAwayError } from '../src/modules/documents/document-worker.js';

const job = {
  ...{ id: 'aaaaaaaa-0000-4000-8000-000000000000', userId: 'a'.repeat(24) },
  ...{ kind: 'pdf' as const, name: 'a.pdf', tries: 1 },
};
const never = new AbortController().signal;
let server: Server | undefined;
afterEach(() => server?.close());

/** A small AI service that always gives this answer. */
async function answering(status: number, body: unknown) {
  const requests: IncomingMessage[] = [];
  server = createServer((req, res) => {
    requests.push(req);
    req.resume();
    if (status === 0) req.socket.destroy();
    else res.writeHead(status).end(JSON.stringify(body));
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server?.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return { requests, reader: createDocumentReader(`http://127.0.0.1:${port}`, 's3') };
}

it('sends the secret and the owner', async () => {
  const text = { total: 1, pages: [{ number: 1, text: 'Hi' }] };
  const { reader, requests } = await answering(200, text);
  expect(await reader.text(job.userId, job.id, 1)).toEqual(text);
  expect(requests[0]?.headers).toMatchObject({
    ...{ authorization: 'Bearer s3', 'x-user-id': job.userId },
  });
});

it('blames the file only if the AI service was reached', async () => {
  const closed = await answering(200, {});
  await new Promise((resolve) => server?.close(resolve));
  await expect(closed.reader.read(job, never)).rejects.toThrow(ReaderAwayError);
  const refused = await answering(401, {});
  await expect(refused.reader.read(job, never)).rejects.toThrow(ReaderAwayError);
  server?.close();
  for (const status of [0, 500, 409]) {
    const { reader } = await answering(status, {});
    const error = await reader.read(job, never).catch((problem: unknown) => problem);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ReaderAwayError);
    server?.close();
  }
});

it('does not trust an answer with another shape', async () => {
  const { reader } = await answering(200, { problem: 'none', pageCount: -1 });
  await expect(reader.read(job, never)).rejects.toThrow();
  await expect(reader.text(job.userId, job.id, 1)).rejects.toMatchObject({
    code: 'TEXT_UNAVAILABLE',
  });
  await expect(reader.search(job.userId, 'rent')).rejects.toMatchObject({
    code: 'SEARCH_UNAVAILABLE',
  });
  await expect(reader.progress(job.userId)).rejects.toMatchObject({
    code: 'PROGRESS_UNAVAILABLE',
  });
});
