import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { openDoor, RefusedRequestError } from '../src/shared/outgoing.js';

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

async function start(answer: RequestListener): Promise<string> {
  server = createServer(answer);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

it('lets a request to our AI service out', async () => {
  const send = openDoor(await start((req, res) => res.end(req.url)));
  const response = await send('/internal/documents/1/text?first=2');
  expect(await response.text()).toBe('/internal/documents/1/text?first=2');
});

it.each([
  'https://example.com/internal/chat',
  'https://api.open-meteo.com/v1/forecast', // Only Python may ask for the weather.
  '//example.com/internal/chat',
  'http://127.0.0.1:1/internal/chat',
  '/docs',
  '/internal/../docs',
])('refuses %s', async (address) => {
  let requests = 0;
  const base = await start((_req, res) => {
    requests += 1;
    res.end();
  });
  await expect(openDoor(base)(address)).rejects.toThrow(RefusedRequestError);
  expect(requests).toBe(0);
});

it('does not follow the AI service to another address', async () => {
  const asked: string[] = [];
  const base = await start((req, res) => {
    asked.push(String(req.url));
    res.writeHead(302, { location: '/internal/other' }).end();
  });
  await expect(openDoor(base)('/internal/chat')).rejects.toThrow(RefusedRequestError);
  expect(asked).toEqual(['/internal/chat']);
});

it('accepts an AI service only on this computer', () => {
  expect(() => openDoor('https://ai.example.com')).toThrow(RefusedRequestError);
  const secrets = {
    ACCESS_TOKEN_SECRET: 'x'.repeat(32),
    AI_SERVICE_SECRET: 'y'.repeat(32),
  };
  const load = (address: string) => () =>
    loadEnv({ ...secrets, MONGODB_URI: 'mongodb://db', AI_SERVICE_URL: address });
  expect(load('https://ai.example.com')).toThrow(/AI_SERVICE_URL: must be on this/);
  expect(load('http://ai:8000')).not.toThrow();
});

it('no other file sends requests itself', () => {
  const source = fileURLToPath(new URL('../src', import.meta.url));
  const waysOut =
    /\bfetch\s*\(|\b(globalThis|global)\.fetch|['"](node:)?(https?|http2|net|tls|dgram)['"]|['"](undici|axios|got|node-fetch|ws)['"]|new (WebSocket|EventSource)/;
  const found = readdirSync(source, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .filter((file) => waysOut.test(readFileSync(join(source, file), 'utf8')))
    .map((file) => relative('.', file).split(sep).join('/'));
  expect(found).toEqual(['shared/outgoing.ts']);
});
