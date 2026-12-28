import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createAiService } from '../src/clients/ai-service.js';
import { checkHealth } from '../src/modules/health/health.service.js';
import { silentLogger } from './helpers.js';

const SECRET = 'only-for-tests-'.repeat(3);

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

/** Starts a real HTTP server that stands in for the Python service. */
async function aiServiceAnswering(status: number, body: unknown) {
  const { service } = await startAiService((_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  return service;
}

async function startAiService(answer: RequestListener, timeoutMs?: number) {
  server = createServer(answer);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { service: createAiService(`http://127.0.0.1:${port}`, SECRET, timeoutMs) };
}

describe('AI service check', () => {
  it('adds what the AI service knows about Ollama', async () => {
    const { dependency } = await aiServiceAnswering(200, {
      service: 'ai',
      status: 'degraded',
      checkedAt: '2026-01-01T00:00:00Z',
      checks: [{ name: 'ollama', status: 'down', latencyMs: 4 }],
    });

    const report = await checkHealth([dependency], silentLogger);

    // The AI service answered, so it is up. Ollama is the part that failed.
    expect(report.status).toBe('degraded');
    expect(report.checks).toEqual([
      { name: 'ai-service', status: 'up', latencyMs: expect.any(Number) },
      { name: 'ollama', status: 'down', latencyMs: 4 },
    ]);
  });

  it.each([
    ['an error', 500, {}],
    ['an answer in the wrong shape', 200, { checks: 'all good' }],
  ])('counts %s as down', async (_name, status, body) => {
    const { dependency } = await aiServiceAnswering(status, body);
    const report = await checkHealth([dependency], silentLogger);
    expect(report.checks).toEqual([
      expect.objectContaining({ name: 'ai-service', status: 'down' }),
    ]);
  });
});

describe('asking the AI', () => {
  it('sends the chat with the secret and the request ID', async () => {
    let received: unknown;
    const { service } = await startAiService(async (req, res) => {
      const { authorization, 'x-request-id': requestId } = req.headers;
      const body: unknown = JSON.parse((await req.toArray()).join(''));
      received = { address: `${req.method} ${req.url}`, authorization, requestId, body };
      res.end(JSON.stringify({ content: 'Hello', isCutOff: false }));
    });

    const reply = await service.askAi([{ role: 'user', content: 'Hi' }], 'request-1');

    expect(reply).toEqual({ content: 'Hello', isCutOff: false });
    expect(received).toEqual({
      address: 'POST /internal/chat',
      authorization: `Bearer ${SECRET}`,
      requestId: 'request-1',
      body: { messages: [{ role: 'user', content: 'Hi' }] },
    });
  });

  it.each([
    [413, {}, 413, 'MESSAGE_TOO_LONG'],
    [503, {}, 503, 'AI_UNAVAILABLE'],
    [504, {}, 504, 'AI_TOO_SLOW'],
    [500, {}, 502, 'AI_FAILED'],
    [401, {}, 502, 'AI_FAILED'], // The secrets differ. The person has not been logged out.
    [200, { answer: 'wrong shape' }, 502, 'AI_FAILED'],
  ])('turns %i %j into %i %s', async (status, body, statusCode, code) => {
    const service = await aiServiceAnswering(status, body);
    const answer = service.askAi([{ role: 'user', content: 'Hi' }], 'r1');
    await expect(answer).rejects.toMatchObject({ statusCode, code });
  });

  it('says that the AI is not running when nothing is there', async () => {
    const { service } = await startAiService(() => {});
    await new Promise((resolve) => server!.close(resolve));
    const answer = service.askAi([{ role: 'user', content: 'Hi' }], 'r1');
    await expect(answer).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });

  it('stops waiting after the time limit', async () => {
    const { service } = await startAiService(() => {}, 50); // Never answers.
    const answer = service.askAi([{ role: 'user', content: 'Hi' }], 'r1');
    await expect(answer).rejects.toMatchObject({ code: 'AI_TOO_SLOW' });
  });
});
