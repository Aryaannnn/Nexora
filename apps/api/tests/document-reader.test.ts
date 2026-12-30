import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { createDocumentReader } from '../src/clients/document-reader.js';

const job = { id: 'aaaaaaaa-0000-4000-8000-000000000000', userId: 'a'.repeat(24) };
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
  return { requests, ...createDocumentReader(`http://127.0.0.1:${port}`, 's3') };
}

it('sends the secret and the owner', async () => {
  const text = { total: 1, pages: [{ number: 1, text: 'Hi' }] };
  const { reader, requests } = await answering(200, text);
  expect(await reader.text(job.userId, job.id, 1)).toEqual(text);
  expect(requests[0]?.headers).toMatchObject({
    ...{ authorization: 'Bearer s3', 'x-user-id': job.userId },
  });
});

it('puts jobs into the queue, and says so when that does not work', async () => {
  const state = {
    isRedisRunning: true,
    isWorkerRunning: false,
    waiting: 2,
    model: 'm',
    problem: null,
  };
  const fine = await answering(200, state);
  expect(await fine.queue.state()).toEqual(state);
  await fine.queue.order([{ documentId: job.id, step: 'read' }]);
  expect(fine.requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
    'GET /internal/jobs',
    'POST /internal/jobs',
  ]);
  expect(fine.requests[1]?.headers.authorization).toBe('Bearer s3');
  server?.close();
  const { queue } = await answering(503, {});
  await expect(queue.order([])).rejects.toThrow('503');
});

it('does not trust an answer with another shape', async () => {
  const { reader, queue } = await answering(200, { problem: 'none', pageCount: -1 });
  await expect(queue.state()).rejects.toThrow();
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
