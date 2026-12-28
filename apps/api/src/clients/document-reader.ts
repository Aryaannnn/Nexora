import type { DocumentText, ReadDocument, ReadResult } from '@assistant/contracts';
import { z } from 'zod';
import {
  ReaderAwayError,
  type DocumentReader,
} from '../modules/documents/document-worker.js';
import { AppError } from '../shared/app-error.js';

// The AI service stops reading after 120 seconds and may have to finish a file before.
const READ_TIMEOUT_MS = 270_000;
const SHORT_TIMEOUT_MS = 10_000;

const resultSchema = z.object({
  problem: z
    .enum([
      ...(['scanned', 'locked', 'damaged', 'empty'] as const),
      ...(['too-many-pages', 'too-much-text', 'too-hard'] as const),
    ])
    .nullable(),
  pageCount: z.number().int().nonnegative(),
  emptyPages: z.number().int().nonnegative(),
}) satisfies z.ZodType<ReadResult>;

const textSchema = z.object({
  total: z.number().int().nonnegative(),
  pages: z.array(z.object({ number: z.number().int().min(1), text: z.string() })),
}) satisfies z.ZodType<DocumentText>;

/** Asks the AI service to read files, and for the text that it keeps. */
export function createDocumentReader(baseUrl: string, secret: string): DocumentReader {
  async function ask(path: string, init: RequestInit, userId?: string) {
    const headers = new Headers({ authorization: `Bearer ${secret}` });
    if (init.body) headers.set('content-type', 'application/json');
    if (userId) headers.set('x-user-id', userId);
    const address = new URL(`/internal/documents${path}`, baseUrl);
    const response = await fetch(address, { ...init, headers }).catch(
      (error: unknown) => {
        throw isAway(error) ? new ReaderAwayError('not there', { cause: error }) : error;
      },
    );
    if (response.ok) return response;
    await response.body?.cancel(); // Free the connection.
    const problem = `the AI service answered ${response.status}`;
    // 401 means that the two services have different secrets. No file can change that.
    throw response.status === 401 ? new ReaderAwayError(problem) : new Error(problem);
  }

  return {
    read: async ({ id, userId, kind }, stopped) => {
      const body: ReadDocument = { documentId: id, userId, kind };
      const response = await ask('/read', {
        method: 'POST',
        body: JSON.stringify(body),
        signal: AbortSignal.any([stopped, AbortSignal.timeout(READ_TIMEOUT_MS)]),
      });
      return resultSchema.parse(await response.json());
    },

    text: async (userId, id, first) => {
      try {
        const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
        const response = await ask(`/${id}/text?first=${first}`, { signal }, userId);
        return textSchema.parse(await response.json());
      } catch (cause) {
        const problem = new AppError(
          503,
          'TEXT_UNAVAILABLE',
          'The text cannot be loaded now. Please try again in a moment.',
        );
        problem.cause = cause;
        throw problem;
      }
    },

    deleteText: async (userId, id) => {
      const signal = AbortSignal.timeout(SHORT_TIMEOUT_MS);
      await ask(`/${id}`, { method: 'DELETE', signal }, userId);
    },
  };
}

/** True if no connection was made. A connection that breaks later is something else. */
function isAway(error: unknown): boolean {
  const cause = error instanceof TypeError ? error.cause : undefined;
  const code = (cause as { code?: unknown } | undefined)?.code;
  return ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(String(code));
}
