import type { ListenEvent, VoiceEvent } from '@assistant/contracts';
import schema from '@assistant/contracts/schemas/listen-event.schema.json' with { type: 'json' };
import request from 'supertest';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { pino } from 'pino';
import { beforeEach, expect, it, vi } from 'vitest';
import type { MessagesRepository } from '../src/modules/chat/messages.repository.js';
import { createVoiceService, type Say } from '../src/modules/speech/voice.service.js';
import { ada, eve, parseEvents, tokenIsUserId } from './chat-helpers.js';
import { buildApp } from './helpers.js';

const isListenEvent = new Ajv2020().compile(schema);
const sound: VoiceEvent = { type: 'sound', sound: 'AAAA' };
const done: VoiceEvent = { type: 'done' };

const answers: Record<string, string> = {
  hello: 'Your blue house is ready. [1]',
  code: '```\nx = 1\n```',
  long: 'This is one more sentence to read. '.repeat(500),
};
const find = vi.fn<MessagesRepository['find']>(async (userId, chat, id) => {
  const content = answers[id];
  if (userId !== ada || chat !== 'chat-1' || !content) return undefined;
  return {
    ...{ id, content, role: id === 'question' ? 'user' : 'assistant' },
    ...{ isCutOff: false, isStopped: false, tools: [], sources: [] },
    createdAt: new Date(),
  };
});

let say: ReturnType<typeof vi.fn<Say>>;
let app: ReturnType<typeof buildApp>;
const says = (...events: VoiceEvent[]): Say =>
  async function* () {
    yield* events;
  };
/** Speaks one sentence, and then waits until somebody stops it. */
const forEver: Say = async function* (_text, { stopped }) {
  yield sound;
  await new Promise((_resolve, reject) => {
    stopped.addEventListener('abort', () => reject(new Error('stopped')));
  });
};

beforeEach(() => {
  say = vi.fn<Say>(says(sound, sound, done));
  answers.question = 'What about my house?';
  app = buildApp({ auth: tokenIsUserId, voice: createVoiceService({ find }, say) });
});

const listen = (id: string, user: string | undefined = ada, chat = 'chat-1') =>
  request(app)
    .post(`/api/v1/conversations/${chat}/messages/${id}/listen`)
    .set(user ? { authorization: `Bearer ${user}` } : {});
const eventsOf = (text: string) => parseEvents(text) as unknown as ListenEvent[];

it('reads a saved answer aloud, without the numbers of its sources', async () => {
  const response = await listen('hello').expect(200);
  const events = eventsOf(response.text);
  expect(events).toEqual([sound, sound, { type: 'done', isCut: false }]);
  expect(events.every((event) => isListenEvent(event))).toBe(true);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(say.mock.calls[0]![0]).toEqual({
    sentences: [{ text: 'Your blue house is ready.', language: 'en' }],
  });
});

it.each([
  ['the answer of another user', 'hello', eve, 'chat-1'],
  ['an answer from another chat', 'hello', ada, 'chat-2'],
  ['a question', 'question', ada, 'chat-1'],
  ['an answer that does not exist', 'nothing', ada, 'chat-1'],
])('does not read %s', async (_name, id, user, chat) => {
  const response = await listen(id, user, chat);
  expect(response.status).toBe(404);
  expect(response.body.message).toBe('This answer does not exist.');
  expect(say).not.toHaveBeenCalled();
});

it('reads nothing to somebody who is not logged in', async () => {
  const response = await request(app).post(
    '/api/v1/conversations/chat-1/messages/hello/listen',
  );
  expect(response.status).toBe(401);
  expect(find).not.toHaveBeenCalledWith(undefined, expect.anything(), expect.anything());
  expect(say).not.toHaveBeenCalled();
});

it('says so when there is only code', async () => {
  const response = await listen('code');
  expect(response.status).toBe(422);
  expect(response.body.code).toBe('NOTHING_TO_SAY');
  expect(say).not.toHaveBeenCalled();
});

it('says so when a long answer was not read to the end', async () => {
  const { text } = await listen('long').expect(200);
  expect(eventsOf(text).at(-1)).toEqual({ type: 'done', isCut: true });
});

it.each([
  ['model-missing', 503, /docker compose run --rm voice-model/],
  ['too-hard', 504, /too much time or memory/],
  ['busy', 409, /somebody else/],
] as const)('explains the problem "%s"', async (reason, status, words) => {
  say.mockImplementation(says({ type: 'failed', reason }));
  const response = await listen('hello');
  expect(response.status).toBe(status);
  expect(response.body.message).toMatch(words);
});

it('tells about a problem in the middle too', async () => {
  say.mockImplementation(says(sound, { type: 'failed', reason: 'too-hard' }));
  const { text } = await listen('hello').expect(200);
  expect(eventsOf(text).at(-1)).toMatchObject({ type: 'failed', code: 'VOICE_FAILED' });
});

it('reads only one answer at a time to each person', async () => {
  say.mockImplementationOnce(forEver);
  const first = listen('hello').then((response) => response);
  await vi.waitFor(() => expect(say).toHaveBeenCalledOnce());
  const second = await listen('hello').expect(200);
  expect(eventsOf(second.text).at(-1)).toEqual({ type: 'done', isCut: false });
  expect(eventsOf((await first).text).at(-1)).toMatchObject({ code: 'VOICE_MOVED_ON' });
});

it('ends the work when the listener goes away', async () => {
  let stopped: AbortSignal | undefined;
  say.mockImplementationOnce((text, options) => {
    stopped = options.stopped;
    return forEver(text, options);
  });
  const listening = listen('hello');
  void listening.then(
    () => {},
    () => {},
  );
  await vi.waitFor(() => expect(say).toHaveBeenCalledOnce());
  listening.abort();
  await vi.waitFor(() => expect(stopped?.aborted).toBe(true));
});

it('writes nothing of it to the log', async () => {
  const lines: string[] = [];
  const logger = pino(
    { level: 'trace' },
    { write: (line: string) => void lines.push(line) },
  );
  const voice = createVoiceService({ find }, say);
  app = buildApp({ logger, auth: tokenIsUserId, voice });
  await listen('hello');
  say.mockImplementation(says(sound, { type: 'failed', reason: 'too-hard' }));
  await listen('hello');
  expect(lines.join()).toContain('/listen');
  expect(lines.join()).toContain('reading aloud failed');
  expect(lines.join()).not.toMatch(/blue|AAAA/);
});
