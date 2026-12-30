import type {
  DocumentSteps,
  DocumentText,
  FoundPieces,
  JobQueue as QueueState,
  OrderJobs,
} from '@assistant/contracts';
import { z } from 'zod';
import type { DocumentReader, JobQueue } from '../modules/documents/document-jobs.js';
import { AppError } from '../shared/app-error.js';
import { openDoor } from '../shared/outgoing.js';

const SHORT_TIMEOUT_MS = 10_000;
// The embedding model may have to be loaded first, next to a chat that is running.
const SEARCH_TIMEOUT_MS = 70_000;

const textSchema = z.object({
  total: z.number().int().nonnegative(),
  pages: z.array(z.object({ number: z.number().int().min(1), text: z.string() })),
}) satisfies z.ZodType<DocumentText>;

const count = z.number().int().nonnegative();
const problemSchema = z.enum(['model-missing', 'ollama-down']).nullable();
const stepsSchema = z.object({
  ...{ model: z.string().min(1), isPaused: z.boolean() },
  documents: z.array(
    z.object({ documentId: z.uuid(), done: count, total: count.nullable() }),
  ),
}) satisfies z.ZodType<DocumentSteps>;

const queueSchema = z.object({
  ...{ isRedisRunning: z.boolean(), isWorkerRunning: z.boolean() },
  ...{ waiting: count.nullable(), model: z.string().min(1) },
  problem: problemSchema,
}) satisfies z.ZodType<QueueState>;

const foundSchema = z.object({
  problem: problemSchema,
  model: z.string().min(1),
  pieces: z.array(
    z.object({ documentId: z.uuid(), page: z.number().int().min(1), text: z.string() }),
  ),
}) satisfies z.ZodType<FoundPieces>;

/** Asks the AI service for the text that it keeps, and to put jobs into the queue. */
export function createDocumentReader(
  baseUrl: string,
  secret: string,
): { reader: DocumentReader; queue: JobQueue } {
  const send = openDoor(baseUrl);

  async function ask(path: string, init: RequestInit, userId?: string) {
    const headers = new Headers({ authorization: `Bearer ${secret}` });
    if (init.body) headers.set('content-type', 'application/json');
    if (userId) headers.set('x-user-id', userId);
    const response = await send(`/internal${path}`, { ...init, headers });
    if (response.ok) return response;
    await response.body?.cancel(); // Free the connection.
    throw new Error(`the AI service answered ${response.status}`);
  }

  const reader: DocumentReader = {
    text: async (userId, id, first) => {
      try {
        const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
        const response = await ask(
          `/documents/${id}/text?first=${first}`,
          { signal },
          userId,
        );
        return textSchema.parse(await response.json());
      } catch (cause) {
        const message = 'The text cannot be loaded now. Please try again in a moment.';
        throw unavailable('TEXT_UNAVAILABLE', message, cause);
      }
    },

    progress: async (userId) => {
      try {
        const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
        const response = await ask('/documents/progress', { signal }, userId);
        return stepsSchema.parse(await response.json());
      } catch (cause) {
        const message = 'The progress cannot be loaded now.';
        throw unavailable('PROGRESS_UNAVAILABLE', message, cause);
      }
    },

    search: async (userId, question) => {
      try {
        const signal = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
        const init = { method: 'POST', body: JSON.stringify({ question }), signal };
        return foundSchema.parse(
          await (await ask('/documents/search', init, userId)).json(),
        );
      } catch (cause) {
        const message = 'Searching does not work now. Please try again in a moment.';
        throw unavailable('SEARCH_UNAVAILABLE', message, cause);
      }
    },

    deleteText: async (userId, id) => {
      const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
      await ask(`/documents/${id}`, { method: 'DELETE', signal }, userId);
    },
  };

  const queue: JobQueue = {
    state: async () => {
      const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
      return queueSchema.parse(await (await ask('/jobs', { signal })).json());
    },
    order: async (jobs) => {
      const body: OrderJobs = { jobs };
      const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
      await ask('/jobs', { method: 'POST', body: JSON.stringify(body), signal });
    },
  };

  return { reader, queue };
}

function unavailable(code: string, message: string, cause: unknown): AppError {
  const problem = new AppError(503, code, message);
  problem.cause = cause;
  return problem;
}
