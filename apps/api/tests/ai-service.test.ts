import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('collecting the record for a receipt', () => {
  const record = {
    ...{ model: 'test:4b', modelCalls: 1, tools: ['weather'], documentIds: [] },
    sent: [{ to: 'open-meteo', what: 'place-name', result: 'sent', count: 1 }],
    ...{ refused: [], isComplete: true },
  };

  it('asks for the record of one request, with the secret', async () => {
    let asked: unknown;
    const { service } = await startAiService((req, res) => {
      asked = [req.method, req.url, req.headers.authorization];
      res.end(JSON.stringify(record));
    });
    await expect(service.collectRecord('request-1')).resolves.toEqual(record);
    expect(asked).toEqual(['GET', '/internal/records/request-1', `Bearer ${SECRET}`]);
  });

  it.each([
    ['there is none', 404, {}],
    ['it has the wrong shape', 200, { ...record, sent: [{ to: 'example.com' }] }],
  ])('gives nothing if %s', async (_why, status, body) => {
    const service = await aiServiceAnswering(status, body);
    await expect(service.collectRecord('request-1')).resolves.toBeUndefined();
  });
});

describe('asking for embeddings of memories', () => {
  const found = { model: 'embed', question: [1, 0], texts: [[0, 1]] };
  const { signal } = new AbortController();

  it('sends the question and the texts, with the secret', async () => {
    let asked: unknown;
    const { service } = await startAiService(async (req, res) => {
      asked = [req.url, req.headers.authorization, (await req.toArray()).join('')];
      res.end(JSON.stringify(found));
    });
    await expect(service.embedMemories('Hi', ['I like tea'], signal)).resolves.toEqual(
      found,
    );
    const body = JSON.stringify({ question: 'Hi', texts: ['I like tea'] });
    expect(asked).toEqual(['/internal/memories/embed', `Bearer ${SECRET}`, body]);
  });

  it.each([
    ['the model is missing', 503, {}],
    ['the shape is wrong', 200, { ...found, question: ['x'] }],
  ])('gives nothing if %s', async (_why, status, body) => {
    const service = await aiServiceAnswering(status, body);
    await expect(service.embedMemories('Hi', [], signal)).resolves.toBeUndefined();
  });
});

describe('asking the AI', () => {
  const question = [{ role: 'user' as const, content: 'Hi' }] satisfies [unknown];
  const text = (piece: string) => `${JSON.stringify({ type: 'text', text: piece })}\n`;
  const documents = {
    ...{ userId: 'a'.repeat(24), documentId: null, mustSearch: true, files: 2 },
    unfinished: null,
  };
  const memory = {
    ...{ given: ['I like tea'], isComplete: true },
    ...{ mustSuggest: false, isForgetting: false },
  };
  const DONE = '{"type":"done","isCutOff":false}\n';

  /** Asks the question and collects the pieces. */
  function ask({ askAi }: ReturnType<typeof createAiService>, stop?: AbortController) {
    const pieces: string[] = [];
    const tools: unknown[] = [];
    const sources: unknown[] = [];
    const answer = askAi(question, {
      requestId: 'request-1',
      timeZone: 'Asia/Kolkata',
      taskPass: 'the-pass',
      documents,
      memory,
      stopped: (stop ?? new AbortController()).signal,
      onText: (piece) => pieces.push(piece),
      onTool: (tool) => tools.push(tool),
      onSource: (source) => sources.push(source),
    });
    return { pieces, tools, sources, answer };
  }

  it('sends the chat with the secret and the request ID', async () => {
    let received: unknown;
    const { service } = await startAiService(async (req, res) => {
      const { authorization, 'x-request-id': requestId } = req.headers;
      const body: unknown = JSON.parse((await req.toArray()).join(''));
      received = { address: `${req.method} ${req.url}`, authorization, requestId, body };
      res.end(text('Hello') + DONE);
    });

    await expect(ask(service).answer).resolves.toEqual({ isCutOff: false });
    expect(received).toEqual({
      address: 'POST /internal/chat',
      authorization: `Bearer ${SECRET}`,
      requestId: 'request-1',
      body: {
        messages: question,
        timeZone: 'Asia/Kolkata',
        taskPass: 'the-pass',
        documents,
        memory,
      },
    });
  });

  it('puts pieces together again when the network cuts them anywhere', async () => {
    const bytes = Buffer.from(text('Grüße') + text(' 🙂\nbye') + DONE);
    const { service } = await startAiService(async (_req, res) => {
      for (const byte of bytes) {
        res.write(Buffer.from([byte]));
        await new Promise((resolve) => setImmediate(resolve));
      }
      res.end();
    });
    const { pieces, answer } = ask(service);
    await answer;
    expect(pieces).toEqual(['Grüße', ' 🙂\nbye']);
  });

  it('passes on what happens to a tool', async () => {
    const sum = { id: 1, name: 'calculate', input: '1 + 1' };
    const steps = [
      { ...sum, status: 'running' },
      { ...sum, status: 'done' },
    ];
    const lines = steps.map((step) => JSON.stringify({ type: 'tool', ...step }) + '\n');
    const { service } = await startAiService((_req, res) => {
      res.end(lines.join('') + text('2') + DONE);
    });
    const { pieces, tools, answer } = ask(service);
    await answer;
    expect(tools).toEqual(steps);
    expect(pieces).toEqual(['2']);
  });

  it('passes on a search and its sources', async () => {
    const unfinished = { files: 1, done: 8, total: null };
    const search = {
      places: 1,
      files: 2,
      problem: 'model-missing',
      model: 'embed',
      unfinished,
    };
    const tool = {
      id: 1,
      name: 'search_documents',
      input: 'fee',
      status: 'done',
      search,
    };
    const documentId = '5d2c1c9e-3a7e-4b43-9c55-0a7d0a1b2c3d';
    const source = { number: 1, documentId, page: 3, quote: 'It costs 54 euros.' };
    const lines = [
      { type: 'tool', ...tool },
      { type: 'source', ...source },
    ];
    const { service } = await startAiService((_req, res) => {
      res.end(
        lines.map((one) => JSON.stringify(one) + '\n').join('') + text('54') + DONE,
      );
    });
    const { tools, sources, answer } = ask(service);
    await answer;
    expect([tools, sources]).toEqual([[tool], [source]]);
  });

  it.each([
    [413, '', 413, 'MESSAGE_TOO_LONG'],
    [500, '', 502, 'AI_FAILED'],
    [401, '', 502, 'AI_FAILED'], // The secrets differ. The person has not been logged out.
    [200, '{"type":"failed","reason":"unavailable"}\n', 503, 'AI_UNAVAILABLE'],
    [200, '{"type":"failed","reason":"too-slow"}\n', 504, 'AI_TOO_SLOW'],
    [200, '{"type":"failed","reason":"broken"}\n', 502, 'AI_FAILED'],
    [200, '{"answer":"wrong shape"}\n', 502, 'AI_FAILED'],
    [
      200,
      '{"type":"tool","id":1,"name":"browse","input":"","status":"done"}\n',
      502,
      'AI_FAILED',
    ],
    [200, text('Once upon'), 502, 'AI_FAILED'], // Ends without "done".
  ])('turns %i %j into %i %s', async (status, body, statusCode, code) => {
    const { service } = await startAiService((_req, res) => {
      res.writeHead(status).end(body);
    });
    await expect(ask(service).answer).rejects.toMatchObject({ statusCode, code });
  });

  it('says that the AI is not running when nothing is there', async () => {
    const { service } = await startAiService(() => {});
    await new Promise((resolve) => server!.close(resolve));
    await expect(ask(service).answer).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
  });

  it('stops waiting after the time limit', async () => {
    const { service } = await startAiService(() => {}, 50); // Never answers.
    await expect(ask(service).answer).rejects.toMatchObject({ code: 'AI_TOO_SLOW' });
  });

  it('hangs up when the answer is stopped', async () => {
    let hungUp!: () => void;
    const hasHungUp = new Promise<void>((resolve) => (hungUp = resolve));
    const stop = new AbortController();
    const { service } = await startAiService((_req, res) => {
      res.on('close', hungUp);
      res.write(text('Once'));
    });
    const { pieces, answer } = ask(service, stop);
    await vi.waitFor(() => expect(pieces).toEqual(['Once']));
    stop.abort();
    await expect(answer).rejects.toThrow();
    await hasHungUp;
  });
});

describe('getting the voice ready', () => {
  it.each([
    ['new-chat', ['POST /internal/chat/ready']],
    ['listening', ['PUT /internal/speech/ready']],
    ['closed', ['DELETE /internal/speech/ready']],
  ] as const)('asks for the right models when %s', async (step, expected) => {
    const asked: string[] = [];
    const { service } = await startAiService((req, res) => {
      expect(req.headers.authorization).toBe(`Bearer ${SECRET}`);
      asked.push(`${req.method} ${req.url}`);
      res.writeHead(204).end();
    });
    await service.prepareVoice(step);
    expect(asked.sort()).toEqual(expected);
  });

  it('never fails, because it only saves time', async () => {
    const service = await aiServiceAnswering(500, {});
    await expect(service.prepareVoice('new-chat')).resolves.toBeUndefined();
  });
});
