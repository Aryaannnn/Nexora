import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createAiService } from '../src/clients/ai-service.js';
import { checkHealth } from '../src/modules/health/health.service.js';
import { silentLogger } from './helpers.js';

let server: Server | undefined;
afterEach(() => server?.close());

/** Starts a real HTTP server that stands in for the Python service. */
async function aiServiceAnswering(status: number, body: unknown) {
  server = createServer((_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return createAiService(`http://127.0.0.1:${port}`).dependency;
}

describe('AI service check', () => {
  it('adds what the AI service knows about Ollama', async () => {
    const dependency = await aiServiceAnswering(200, {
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
    const dependency = await aiServiceAnswering(status, body);
    const report = await checkHealth([dependency], silentLogger);
    expect(report.checks).toEqual([
      expect.objectContaining({ name: 'ai-service', status: 'down' }),
    ]);
  });
});
