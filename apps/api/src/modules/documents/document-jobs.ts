import type {
  ClaimJob,
  DocumentJob,
  DocumentSteps,
  DocumentText,
  FoundPieces,
  JobQueue as QueueState,
  JobReply,
  OrderedJob,
  ReportJob,
} from '@assistant/contracts';
import type { Logger } from '../../shared/logger.js';
import type { DocumentsRepository, OwnedDocument } from './documents.repository.js';
import type { FileStore } from './file-store.js';

/** The AI service, which keeps the text of the files and searches in it. */
export interface DocumentReader {
  text: (userId: string, id: string, first: number) => Promise<DocumentText>;
  deleteText: (userId: string, id: string) => Promise<void>;
  progress: (userId: string) => Promise<DocumentSteps>;
  search: (userId: string, question: string) => Promise<FoundPieces>;
}

/** The queue in Redis. We reach it through the AI service, which speaks to Celery. */
export interface JobQueue {
  state: () => Promise<QueueState>;
  /** Puts jobs in. They carry only the IDs of the documents. */
  order: (jobs: OrderedJob[]) => Promise<void>;
}

export interface DocumentJobs {
  start: () => void;
  /** Tells it that there is something to do. */
  wake: () => void;
  /** Removes the quotes, the text, the file and the record, in this order. */
  clean: (document: OwnedDocument) => Promise<void>;
  stop: () => Promise<void>;

  // For the worker, which takes the jobs out of the queue.
  /** Undefined if there is nothing to do: deleted, finished, or somebody has it. */
  claim: (id: string, request: ClaimJob) => Promise<DocumentJob | undefined>;
  report: (id: string, report: ReportJob) => Promise<JobReply>;
}

/**
 * Sees to it that every unfinished document has a job in the queue.
 *
 * MongoDB knows what is unfinished, who works on it, and when to try again. The queue is
 * only a list of IDs. If it gets lost, everything unfinished is simply ordered again.
 */
export function createDocumentJobs(
  records: DocumentsRepository,
  files: FileStore,
  reader: Pick<DocumentReader, 'deleteText'>,
  queue: JobQueue,
  /** Saved answers may quote the file. */
  removeQuotes: (userId: string, documentId: string) => Promise<void>,
  logger: Logger,
  { retryMs = 5000, idleMs = 30_000, graceMs = 10_000 } = {},
): DocumentJobs {
  let isStopped = false;
  let hasNews = false;
  let wakeUp = () => {};
  let work: Promise<void> | undefined;

  const wake = () => {
    hasNews = true;
    wakeUp();
  };

  function rest(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wakeUp = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async function clean(document: OwnedDocument): Promise<void> {
    await removeQuotes(document.userId, document.id);
    await reader.deleteText(document.userId, document.id);
    await files.remove(document.id);
    // The record goes last, so that a restart still knows what to finish. If the worker
    // has the document at the moment, it stays, and all of this is done once more.
    await records.remove(document);
  }

  /** Orders what has no job yet. Returns how long to rest. */
  async function order(): Promise<number> {
    const state = await queue.state();
    if (!state.isRedisRunning) return retryMs;
    // An empty queue: jobs that we have ordered may have been lost with Redis. One that
    // is ordered twice does no harm, because only one of them can claim the document.
    const lostBefore = new Date(Date.now() - graceMs); // The worker may just have it.
    const isEmpty = state.waiting === 0;
    const due = await records.due(state.model, isEmpty ? lostBefore : undefined);
    if (due.length > 0) {
      await queue.order(due);
      await records.markOrdered(due.map(({ documentId }) => documentId));
    }
    const next = await records.nextMoment();
    if (!next) return idleMs;
    return Math.min(idleMs, Math.max(next.getTime() - Date.now(), 0) + 20);
  }

  async function run(): Promise<void> {
    const startedAt = new Date();
    let isRecovered = false;
    while (!isStopped) {
      hasNews = false;
      let pause = retryMs;
      try {
        if (!isRecovered) await records.recover(startedAt);
        isRecovered = true;
        pause = await order();
      } catch (error) {
        // MongoDB, the AI service or Redis is away for a moment. Never give up for good.
        logger.warn({ err: error }, 'jobs not ordered, trying again soon');
      }
      try {
        for (const document of await records.listDeleting()) await clean(document);
      } catch (error) {
        logger.warn({ err: error }, 'deleting did not work, trying again soon');
        pause = Math.min(pause, retryMs);
      }
      if (!hasNews && !isStopped) await rest(pause);
    }
  }

  return {
    start: () => {
      work ??= run();
    },
    wake,
    clean,
    stop: async () => {
      isStopped = true;
      wakeUp();
      await work;
    },

    claim: (id, { model }) => records.claim(id, model),

    report: async (id, report) => {
      const order = await records.report(id, report);
      // The next step, the next try or the rest of the cleaning.
      if (report.state !== 'working') wake();
      return { order };
    },
  };
}
