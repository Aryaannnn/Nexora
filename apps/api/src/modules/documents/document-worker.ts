import type {
  DocumentText,
  FoundPieces,
  ReadResult,
  SearchProgress,
} from '@assistant/contracts';
import type { Logger } from '../../shared/logger.js';
import type { DocumentsRepository, Job } from './documents.repository.js';
import type { FileStore } from './file-store.js';

/** The AI service, which reads the files, keeps their text and searches in it. */
export interface DocumentReader {
  read: (job: Job, stopped: AbortSignal) => Promise<ReadResult>;
  text: (userId: string, id: string, first: number) => Promise<DocumentText>;
  /** Stops the reading of this file too, if it is going on. */
  deleteText: (userId: string, id: string) => Promise<void>;
  /** Puts a document on the AI service's own list. Asking twice changes nothing. */
  prepare: (job: Job) => Promise<void>;
  progress: (userId: string) => Promise<SearchProgress>;
  search: (userId: string, question: string) => Promise<FoundPieces>;
}

/** The AI service could not be asked at all, so the file is not to blame. */
export class ReaderAwayError extends Error {}

export interface DocumentWorker {
  start: () => void;
  /** Tells it that there is something to do. */
  wake: () => void;
  /** Removes the quotes, the text, the file and the record, in this order. */
  clean: (job: Job) => Promise<void>;
  /** Ends the reading for now. The file goes on after the next start. */
  stop: () => Promise<void>;
}

const MAX_TRIES = 3;

/**
 * Reads files in the background, one after another. The waiting list is the `documents`
 * collection itself, so a restart loses nothing. This works with one copy of the API.
 */
export function createDocumentWorker(
  records: DocumentsRepository,
  files: FileStore,
  reader: DocumentReader,
  /** Saved answers may quote the file. */
  removeQuotes: (userId: string, documentId: string) => Promise<void>,
  logger: Logger,
  { retryMs = 5000, idleMs = 30_000 } = {},
): DocumentWorker {
  const stopped = new AbortController();
  let current: { id: string; done: Promise<void> } | undefined;
  let wakeUp = () => {};
  let hasNews = false;
  let work: Promise<void> | undefined;

  function rest(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wakeUp = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  /** Returns false if it did not work and a short break is a good idea. */
  async function read(job: Job): Promise<boolean> {
    try {
      await records.finish(job, await reader.read(job, stopped.signal));
      return true;
    } catch (error) {
      if (stopped.signal.aborted) {
        await records.putBack(job, false);
        return true;
      }
      logger.warn({ err: error, documentId: job.id, tries: job.tries }, 'not read');
      const isAway = error instanceof ReaderAwayError;
      if (!isAway && job.tries >= MAX_TRIES) {
        const result = { problem: 'gave-up' as const, pageCount: 0, emptyPages: 0 };
        await records.finish(job, result);
        return true;
      }
      await records.putBack(job, !isAway);
      return false;
    }
  }

  async function clean(job: Job): Promise<void> {
    await removeQuotes(job.userId, job.id);
    await reader.deleteText(job.userId, job.id);
    if (current?.id === job.id) {
      // The reading may have saved something just before it stopped.
      await current.done;
      await reader.deleteText(job.userId, job.id);
    }
    await files.remove(job.id);
    await records.remove(job); // Last, so that a restart still knows what to finish.
    wakeUp(); // If its reading was stopped, the next file need not wait.
  }

  /** Returns false if there was nothing to do. */
  async function doNext(): Promise<boolean> {
    const job = await records.claim();
    if (!job) return false;
    const done = read(job);
    current = { id: job.id, done: done.then(() => {}).catch(() => {}) };
    let isFine: boolean;
    try {
      isFine = await done;
    } finally {
      current = undefined;
    }
    if (!isFine && !stopped.signal.aborted) await rest(retryMs);
    return true;
  }

  async function run(): Promise<void> {
    const startedAt = new Date();
    let isRecovered = false;
    while (!stopped.signal.aborted) {
      try {
        if (!isRecovered) await records.recover(MAX_TRIES, startedAt);
        isRecovered = true;
        hasNews = false;
        if (await doNext()) continue;
        for (const job of await records.listDeleting()) await clean(job);
        // Also files from before there was a search. The AI service does the work.
        for (const job of await records.listUnprepared()) {
          await reader.prepare(job);
          await records.markPrepared(job);
        }
        if (!hasNews && !stopped.signal.aborted) await rest(idleMs);
      } catch (error) {
        // MongoDB or the AI service is away for a moment. Never give up for good.
        logger.warn({ err: error }, 'document work failed, trying again soon');
        if (!stopped.signal.aborted) await rest(retryMs);
      }
    }
  }

  return {
    start: () => {
      work ??= run();
    },
    wake: () => {
      hasNews = true;
      wakeUp();
    },
    clean,
    stop: async () => {
      stopped.abort();
      wakeUp();
      await work;
    },
  };
}
