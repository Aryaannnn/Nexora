import type { HeardSpeech } from '@assistant/contracts';
import schema from '@assistant/contracts/schemas/transcript.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import { createServer, request as rawRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pino } from 'pino';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSpeechService,
  type Listen,
  type PrepareVoice,
} from '../src/modules/speech/speech.service.js';
import { MAX_BYTES } from '../src/modules/speech/recording.js';
import { ada, eve, tokenIsUserId } from './chat-helpers.js';
import { buildApp } from './helpers.js';

const isTranscript = new Ajv2020().compile(schema);
const heard: HeardSpeech = { text: 'Hello Nexora', language: 'en', problem: null };

let listen: ReturnType<typeof vi.fn<Listen>>;
let prepare: ReturnType<typeof vi.fn<PrepareVoice>>;
let app: ReturnType<typeof buildApp>;
beforeEach(() => {
  listen = vi.fn<Listen>(async () => heard);
  prepare = vi.fn<PrepareVoice>(async () => {});
  app = buildApp({ auth: tokenIsUserId, speech: createSpeechService(listen, prepare) });
});

/** What our page sends: WAV with 16 kHz, one channel and 16 bit. */
function wav(seconds = 1, change: (sound: Buffer) => void = () => {}): Buffer {
  const size = Math.round(seconds * 16_000) * 2;
  const sound = Buffer.alloc(44 + size);
  sound.write('RIFF', 0, 'latin1');
  sound.writeUInt32LE(36 + size, 4);
  sound.write('WAVEfmt ', 8, 'latin1');
  sound.writeUInt32LE(16, 16);
  sound.writeUInt16LE(1, 20);
  sound.writeUInt16LE(1, 22);
  sound.writeUInt32LE(16_000, 24);
  sound.writeUInt32LE(32_000, 28);
  sound.writeUInt16LE(2, 32);
  sound.writeUInt16LE(16, 34);
  sound.write('data', 36, 'latin1');
  sound.writeUInt32LE(size, 40);
  change(sound);
  return sound;
}

const speak = (sound: Buffer, user: string | undefined = ada, type = 'audio/wav') =>
  request(app)
    .post('/api/v1/speech?language=auto')
    .set(user ? { authorization: `Bearer ${user}` } : {})
    .set('content-type', type)
    .send(sound);

it('gives the text of a recording', async () => {
  const sound = wav();
  const response = await speak(sound).expect(200);
  expect(response.body).toEqual({ text: 'Hello Nexora', language: 'en' });
  expect(isTranscript(response.body)).toBe(true);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(listen).toHaveBeenCalledOnce();
  expect(listen.mock.calls[0]?.[0].equals(sound)).toBe(true);
  expect(listen.mock.calls[0]?.[1]).toBe('auto');
});

describe('refuses, without asking the AI service', () => {
  it('somebody who is not logged in', async () => {
    const response = await request(app)
      .post('/api/v1/speech?language=en')
      .set('content-type', 'audio/wav')
      .send(wav());
    expect(response.status).toBe(401);
    expect(listen).not.toHaveBeenCalled();
  });

  it.each([
    ['another type', wav(), 'audio/webm'],
    ['a file that only says it is a recording', Buffer.from('%PDF-1.7 hello'), undefined],
    ['nothing', Buffer.alloc(0), undefined],
    ['two channels', wav(1, (sound) => sound.writeUInt16LE(2, 22)), undefined],
    ['a wrong length', wav(1, (sound) => sound.writeUInt32LE(8, 40)), undefined],
    ['something added', Buffer.concat([wav(), Buffer.from('more')]), undefined],
  ])('%s', async (_name, sound, type) => {
    const response = await speak(sound, ada, type);
    expect(response.status).toBe(415);
    expect(response.body.code).toBe('NOT_A_RECORDING');
    expect(listen).not.toHaveBeenCalled();
  });

  it('more than a minute', async () => {
    expect((await speak(wav(61))).status).toBe(200); // One second to spare.
    listen.mockClear();
    const response = await speak(wav(61.5));
    expect(response.status).toBe(413);
    expect(response.body.message).toBe('A recording can have at most 60 seconds.');
    expect(listen).not.toHaveBeenCalled();
  });

  it('a language that it does not know', async () => {
    const response = await request(app)
      .post('/api/v1/speech?language=fr')
      .set({ authorization: `Bearer ${ada}`, 'content-type': 'audio/wav' })
      .send(wav());
    expect(response.status).toBe(400);
    expect(listen).not.toHaveBeenCalled();
  });
});

it('stops reading a body that does not say how long it is', async () => {
  const server = createServer(app).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const status = await new Promise((resolve, reject) => {
    const path = '/api/v1/speech?language=en';
    const headers = { authorization: `Bearer ${ada}`, 'content-type': 'audio/wav' };
    const sent = rawRequest({ port, path, method: 'POST', headers }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    sent.on('error', reject);
    sent.write(Buffer.alloc(MAX_BYTES)); // Without a content-length.
    sent.end(Buffer.alloc(1000));
  });
  server.close();
  expect(status).toBe(413);
  expect(listen).not.toHaveBeenCalled();
});

it.each([
  ['silence', 422, /heard no speech/],
  ['damaged', 422, /broken/],
  ['too-long', 413, /60 seconds/],
  ['model-missing', 503, /docker compose run --rm speech-model/],
  ['too-hard', 504, /shorter recording/],
] as const)('explains the problem "%s"', async (problem, status, words) => {
  listen.mockResolvedValue({ text: '', language: 'en', problem });
  const response = await speak(wav());
  expect(response.status).toBe(status);
  expect(response.body.message).toMatch(words);
});

it('takes one recording at a time from each person', async () => {
  let finish = (_heard: HeardSpeech) => {};
  listen.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  const first = speak(wav()).then((response) => response);
  await vi.waitFor(() => expect(listen).toHaveBeenCalledOnce());

  expect((await speak(wav())).body.code).toBe('SPEECH_BUSY');
  // Somebody else is not affected, and gets only their own text.
  listen.mockResolvedValueOnce({ ...heard, text: 'I am Eve' });
  expect((await speak(wav(), eve)).body.text).toBe('I am Eve');

  finish({ ...heard, text: 'I am Ada' });
  expect((await first).body.text).toBe('I am Ada');
  expect((await speak(wav())).status).toBe(200); // Free again.
});

it('ends the work after Cancel, and then takes a new recording', async () => {
  let stopped: AbortSignal | undefined;
  listen.mockImplementationOnce((_sound, _language, options) => {
    stopped = options.stopped;
    return new Promise((_resolve, reject) => {
      options.stopped.addEventListener('abort', () => reject(new Error('stopped')));
    });
  });
  const cancelled = speak(wav());
  const ended = cancelled.then(
    () => 'answered',
    () => 'cancelled',
  );
  await vi.waitFor(() => expect(listen).toHaveBeenCalledOnce());
  cancelled.abort();
  await vi.waitFor(() => expect(stopped?.aborted).toBe(true));
  await vi.waitFor(async () => expect((await speak(wav())).status).toBe(200));
  void ended;
});

it('writes nothing of it to the log', async () => {
  const lines: string[] = [];
  const logger = pino(
    { level: 'trace' },
    { write: (line: string) => void lines.push(line) },
  );
  app = buildApp({
    logger,
    auth: tokenIsUserId,
    speech: createSpeechService(listen, prepare),
  });
  await speak(wav());
  listen.mockResolvedValue({ text: '', language: 'en', problem: 'too-hard' });
  await speak(wav());
  expect(lines.join()).toContain('/api/v1/speech');
  expect(lines.join()).not.toMatch(/Hello|language|RIFF/);
});

describe('voice mode', () => {
  const ready = (step: string, user?: string) =>
    request(app)
      .put(`/api/v1/speech/ready?step=${step}`)
      .set(user ? { authorization: `Bearer ${user}` } : {});

  it('gets the models ready, and lets them go again', async () => {
    for (const step of ['new-chat', 'listening', 'closed']) {
      await ready(step, ada).expect(204);
      expect(prepare).toHaveBeenLastCalledWith(step);
    }
  });

  it('does it only for people who are logged in, and only in these steps', async () => {
    await ready('listening').expect(401);
    await ready('everything', ada).expect(400);
    expect(prepare).not.toHaveBeenCalled();
  });
});
