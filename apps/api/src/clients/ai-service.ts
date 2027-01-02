import type {
  AnswerRecord,
  ChatEvent,
  ChatRequest,
  EmbedMemories,
  HealthReport,
  HeardSpeech,
  MemoryEmbeddings,
  VoiceEvent,
} from '@assistant/contracts';
import { z } from 'zod';
import type { AskAi } from '../modules/chat/chat.service.js';
import type { Dependency } from '../modules/health/health.service.js';
import type { CollectRecord } from '../modules/chat/receipts.js';
import type { EmbedMemories as AskForEmbeddings } from '../modules/memories/memory-picker.js';
import type { Listen, PrepareVoice } from '../modules/speech/speech.service.js';
import type { Say } from '../modules/speech/voice.service.js';
import { AppError } from '../shared/app-error.js';
import { openDoor } from '../shared/outgoing.js';

// The AI service gives up after 280 seconds, so it normally answers first. Node.js
// itself stops waiting at 300.
const CHAT_TIMEOUT_MS = 290_000;
// After "Stop", the AI service waits up to 3 seconds for its work to end.
const RECORD_TIMEOUT_MS = 5000;
// The embedding model may have to be loaded first.
const EMBED_TIMEOUT_MS = 40_000;
// The AI service gives up after 180 seconds, and may have to finish another one before.
const SPEECH_TIMEOUT_MS = 290_000;
// A long answer takes many minutes to read. The AI service gives up after 15.
const VOICE_TIMEOUT_MS = 910_000;
const READY_TIMEOUT_MS = 5000;
/** The chat model is loaded, and reads its instructions. */
const READING_LIMIT_MS = 4 * 60_000;

// Types disappear when the program runs, so data from another service is checked
// here. `satisfies` makes TypeScript complain if this stops matching the contract.
const reportSchema = z.object({
  service: z.string(),
  status: z.enum(['ok', 'degraded']),
  checkedAt: z.string(),
  checks: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['up', 'down']),
      latencyMs: z.number().int().nonnegative(),
      waiting: z.number().int().nonnegative().nullish(),
    }),
  ),
}) satisfies z.ZodType<HealthReport>;

const unfinished = z
  .object({
    files: z.number().int().min(1),
    done: z.number().int().min(0),
    total: z.number().int().min(0).nullable(),
  })
  .nullable();
const step = z.object({ title: z.string().min(1).max(120), due: z.iso.date() });
const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1) }),
  z.object({
    type: z.literal('tool'),
    id: z.number().int().min(1),
    name: z.enum([
      'calculate',
      'current_time',
      'weather',
      'list_tasks',
      'add_task',
      'complete_task',
      'set_reminder',
      'draft_email',
      'make_study_plan',
      'search_documents',
      'suggest_memory',
      'unfinished',
      'memory_page',
    ]),
    input: z.string().max(200),
    status: z.enum(['running', 'done', 'failed']),
    email: z
      .object({
        to: z.string().max(254),
        subject: z.string().max(200),
        text: z.string().min(1).max(4000),
      })
      .exactOptional(),
    plan: z
      .object({ goal: z.string().min(1).max(120), steps: z.tuple([step], step) })
      .exactOptional(),
    search: z
      .object({
        places: z.number().int().min(0),
        files: z.number().int().min(0),
        problem: z.enum(['model-missing', 'ollama-down']).nullable(),
        model: z.string().min(1),
        unfinished,
      })
      .exactOptional(),
  }),
  z.object({
    type: z.literal('source'),
    number: z.number().int().min(1),
    documentId: z.uuid(),
    page: z.number().int().min(1),
    quote: z.string().min(1).max(300),
  }),
  z.object({ type: z.literal('done'), isCutOff: z.boolean() }),
  z.object({
    type: z.literal('failed'),
    reason: z.enum(['unavailable', 'too-slow', 'broken']),
  }),
]) satisfies z.ZodType<ChatEvent>;

const count = z.number().int().min(1);
const recordSchema = z.object({
  model: z.string().min(1),
  modelCalls: z.number().int().min(0),
  tools: z.array(
    z.enum([
      'calculate',
      'current_time',
      'weather',
      'list_tasks',
      'add_task',
      'complete_task',
      'set_reminder',
      'draft_email',
      'make_study_plan',
      'search_documents',
      'suggest_memory',
    ]),
  ),
  documentIds: z.array(z.uuid()),
  sent: z.array(
    z.object({
      to: z.enum(['open-meteo', 'ollama-cloud']),
      what: z.enum(['place-name', 'coordinates', 'chat']),
      result: z.enum(['sent', 'no-connection']),
      count,
    }),
  ),
  refused: z.array(
    z.object({
      what: z.enum([
        'add_task',
        'complete_task',
        'set_reminder',
        'weather',
        'request',
        'suggest_memory',
      ]),
      reason: z.enum(['after-reading', 'limit', 'address']),
      count,
    }),
  ),
  isComplete: z.boolean(),
}) satisfies z.ZodType<AnswerRecord>;

const vector = z.array(z.number());
const embeddingsSchema = z.object({
  model: z.string().min(1),
  question: vector,
  texts: z.array(vector),
}) satisfies z.ZodType<MemoryEmbeddings>;

const heardSchema = z.object({
  text: z.string().max(4000),
  language: z.enum(['en', 'hi']),
  problem: z
    .enum(['silence', 'damaged', 'too-long', 'model-missing', 'too-hard'])
    .nullable(),
}) satisfies z.ZodType<HeardSpeech>;

const voiceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sound'), sound: z.base64().min(1).max(8_000_000) }),
  z.object({ type: z.literal('done') }),
  z.object({
    type: z.literal('failed'),
    reason: z.enum(['model-missing', 'too-hard', 'busy']),
  }),
]) satisfies z.ZodType<VoiceEvent>;

const STATUS_FOR_REASON = { unavailable: 503, 'too-slow': 504, broken: 502 };

export function createAiService(
  baseUrl: string,
  secret: string,
  chatTimeoutMs = CHAT_TIMEOUT_MS,
) {
  const send = openDoor(baseUrl);

  const dependency: Dependency = {
    name: 'ai-service',
    ping: async (signal) => {
      const response = await send('/internal/status', { signal });
      if (!response.ok) {
        await response.body?.cancel(); // Free the connection.
        throw new Error(`AI service answered ${response.status}`);
      }
      return reportSchema.parse(await response.json()).checks;
    },
  };

  const askAi: AskAi = async (messages, options) => {
    const { requestId, timeZone, taskPass, documents, memory, stopped } = options;
    const { onText, onTool, onSource } = options;
    const body: ChatRequest = { messages, timeZone, taskPass, documents, memory };
    try {
      const response = await send('/internal/chat', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
          'x-request-id': requestId,
        },
        body: JSON.stringify(body),
        // Closing this request makes the AI service close its request to Ollama.
        signal: AbortSignal.any([stopped, AbortSignal.timeout(chatTimeoutMs)]),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel(); // Free the connection.
        throw problemFor(response.status);
      }
      for await (const line of linesOf(response.body)) {
        const event = eventSchema.parse(JSON.parse(line));
        if (event.type === 'done') return { isCutOff: event.isCutOff };
        if (event.type === 'failed') throw problemFor(STATUS_FOR_REASON[event.reason]);
        if (event.type === 'tool') {
          const { id, name, input, status, email, plan, search } = event;
          onTool({
            ...{ id, name, input, status },
            ...(email && { email }),
            ...(plan && { plan }),
            ...(search && { search }),
          });
        } else if (event.type === 'source') {
          const { number, documentId, page, quote } = event;
          onSource({ number, documentId, page, quote });
        } else onText(event.text);
      }
      throw new Error('the AI service stopped halfway');
    } catch (error) {
      if (error instanceof AppError) throw error;
      // `cause` puts the real reason in our log. The person never sees it.
      throw problemFor(statusFor(error), error);
    }
  };

  const collectRecord: CollectRecord = async (requestId) => {
    try {
      const response = await send(`/internal/records/${encodeURIComponent(requestId)}`, {
        headers: { authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(RECORD_TIMEOUT_MS),
      });
      if (response.ok) return recordSchema.parse(await response.json());
      await response.body?.cancel(); // Free the connection.
      return undefined;
    } catch {
      return undefined; // The receipt says that it does not know.
    }
  };

  const embedMemories: AskForEmbeddings = async (question, texts, stopped) => {
    const body: EmbedMemories = { question, texts };
    try {
      const response = await send('/internal/memories/embed', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([stopped, AbortSignal.timeout(EMBED_TIMEOUT_MS)]),
      });
      if (response.ok) return embeddingsSchema.parse(await response.json());
      await response.body?.cancel(); // Free the connection.
      return undefined;
    } catch {
      return undefined; // Then the words must do.
    }
  };

  const listen: Listen = async (sound, language, { requestId, stopped }) => {
    try {
      const response = await send(`/internal/speech?language=${language}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'audio/wav',
          'x-request-id': requestId,
        },
        body: new Uint8Array(sound),
        signal: AbortSignal.any([stopped, AbortSignal.timeout(SPEECH_TIMEOUT_MS)]),
      });
      if (response.ok) return heardSchema.parse(await response.json());
      await response.body?.cancel(); // Free the connection.
      throw new Error(`AI service answered ${response.status}`);
    } catch (cause) {
      const problem = new AppError(
        503,
        'SPEECH_UNAVAILABLE',
        'Speaking does not work now. You can still type.',
      );
      problem.cause = cause;
      throw problem;
    }
  };

  const say: Say = async function* (text, { requestId, stopped }) {
    try {
      const response = await send('/internal/speech/aloud', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
          'x-request-id': requestId,
        },
        body: JSON.stringify(text),
        // Closing this request ends the program that speaks.
        signal: AbortSignal.any([stopped, AbortSignal.timeout(VOICE_TIMEOUT_MS)]),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel(); // Free the connection.
        throw new Error(`AI service answered ${response.status}`);
      }
      for await (const line of linesOf(response.body)) {
        const event = voiceSchema.parse(JSON.parse(line));
        yield event;
        if (event.type !== 'sound') return;
      }
      throw new Error('the AI service stopped halfway');
    } catch (cause) {
      const problem = new AppError(
        503,
        'VOICE_UNAVAILABLE',
        'Reading aloud does not work now. You can still read the answer.',
      );
      problem.cause = cause;
      throw problem;
    }
  };

  /** It only makes the next steps faster, so a failure is no reason to tell anybody. */
  const prepareVoice: PrepareVoice = async (step) => {
    const call = async (method: string, path: string, limit = READY_TIMEOUT_MS) => {
      try {
        const response = await send(path, {
          method,
          headers: { authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(limit),
        });
        await response.body?.cancel(); // Free the connection.
      } catch {
        // Then the models are loaded when they are needed.
      }
    };
    // Not together: each of them needs the whole processor, and both would be very slow.
    if (step === 'new-chat')
      return call('POST', '/internal/chat/ready', READING_LIMIT_MS);
    return call(step === 'closed' ? 'DELETE' : 'PUT', '/internal/speech/ready');
  };

  return { dependency, askAi, collectRecord, embedMemories, listen, say, prepareVoice };
}

/** Cuts a stream into lines. A network packet may end anywhere, even inside a letter. */
async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const packet of body) {
    const lines = (rest + decoder.decode(packet, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    yield* lines;
  }
}

/** Finds the status that fits when the AI service gave none. */
function statusFor(error: unknown): number {
  if (error instanceof Error && error.name === 'TimeoutError') return 504;
  if (error instanceof TypeError) return 503; // How fetch says "cannot connect".
  return 502;
}

/** Turns the AI service's status into words for the person who is waiting. */
function problemFor(status: number, cause?: unknown): AppError {
  const problem =
    status === 413
      ? new AppError(413, 'MESSAGE_TOO_LONG', 'This message is too long for the AI.')
      : status === 503
        ? new AppError(
            503,
            'AI_UNAVAILABLE',
            'The AI is not running. The status page shows what is missing.',
          )
        : status === 504
          ? new AppError(504, 'AI_TOO_SLOW', 'The AI took too long to answer.')
          : new AppError(502, 'AI_FAILED', 'The AI could not answer.');
  problem.cause = cause ?? new Error(`AI service reported ${status}`);
  return problem;
}
