import type {
  Document,
  DocumentText,
  PreparingDocument,
  SearchProgress,
  SearchResults,
} from '@assistant/contracts';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { AppError } from '../../shared/app-error.js';
import type { Logger } from '../../shared/logger.js';
import type { DocumentJobs, DocumentReader, JobQueue } from './document-jobs.js';
import type { DocumentsRepository } from './documents.repository.js';
import {
  cleanName,
  createContentCheck,
  kindOf,
  MAX_FILE_BYTES,
  tooBig,
} from './file-content.js';
import type { FileStore } from './file-store.js';

const MAX_FILES = 100;
const MAX_TOTAL_BYTES = 1024 ** 3;
const DELETE_WAIT_MS = 5000;

export interface Upload {
  name: string;
  /** What the browser says. It is only good for refusing early. */
  declaredSize: number;
  content: Readable;
}

export interface DocumentsService {
  upload: (userId: string, upload: Upload) => Promise<Document>;
  list: (userId: string) => Promise<Document[]>;
  find: (userId: string, id: string) => Promise<Document>;
  text: (userId: string, id: string, first: number) => Promise<DocumentText>;
  /** Gives a file that failed another chance. */
  retry: (userId: string, id: string) => Promise<Document>;
  delete: (userId: string, id: string) => Promise<void>;
  /** The files that are not fully searchable yet. Chat asks this for every answer. */
  unsearchable: (userId: string) => Promise<PreparingDocument[]>;
  /** The same, and what the work is waiting for. */
  progress: (userId: string) => Promise<SearchProgress>;
  search: (userId: string, question: string) => Promise<SearchResults>;
}

export function createDocumentsService(
  records: DocumentsRepository,
  files: FileStore,
  reader: DocumentReader,
  queue: Pick<JobQueue, 'state'>,
  jobs: Pick<DocumentJobs, 'wake' | 'clean'>,
  logger: Logger,
): DocumentsService {
  // One upload at a time for each person. Otherwise many at once could together go far
  // over the limits, because each of them would still see enough room.
  const uploading = new Set<string>();

  async function find(userId: string, id: string): Promise<Document> {
    const document = await records.find(userId, id);
    // Someone else's document gets the same answer as one that never existed.
    if (!document) throw notFound();
    return document;
  }

  async function stepsOf(userId: string) {
    const steps = await reader.progress(userId);
    // Our own records say which files are unfinished, and the AI service how far.
    const known = new Map(steps.documents.map((one) => [one.documentId, one]));
    const unfinished = await records.unsearchable(userId, steps.model);
    const documents = unfinished.map(({ id, hasFailed }) => {
      const { done, total } = known.get(id) ?? { done: 0, total: null };
      return { documentId: id, done, total, hasFailed };
    });
    return { ...steps, documents };
  }

  async function store(userId: string, upload: Upload): Promise<Document> {
    const name = cleanName(upload.name);
    const kind = kindOf(name);
    if (upload.declaredSize > MAX_FILE_BYTES) throw tooBig();
    const usage = await records.usage(userId);
    if (usage.files >= MAX_FILES) throw tooMany();
    if (usage.bytes + upload.declaredSize > MAX_TOTAL_BYTES) throw noRoom();

    const id = randomUUID();
    const check = createContentCheck(kind);
    await files.save(id, upload.content, check.add);
    try {
      const size = check.end();
      if (usage.bytes + size > MAX_TOTAL_BYTES) throw noRoom();
      await records.add(userId, { id, name, kind, size });
      await files.keep(id);
      const document = await records.open(userId, id);
      jobs.wake();
      return document;
    } catch (error) {
      await files.remove(id);
      await records.markDeleting(userId, id); // The background work removes the record.
      throw error;
    }
  }

  return {
    upload: async (userId, upload) => {
      if (uploading.has(userId)) {
        throw new AppError(
          409,
          'ALREADY_UPLOADING',
          'Another file is still being uploaded. Wait for it, then try again.',
        );
      }
      uploading.add(userId);
      try {
        return await store(userId, upload);
      } finally {
        uploading.delete(userId);
      }
    },

    list: (userId) => records.list(userId),
    find,

    text: async (userId, id, first) => {
      const { status } = await find(userId, id);
      if (status !== 'ready') {
        throw new AppError(409, 'NOT_READY', 'This document has no text to show yet.');
      }
      return reader.text(userId, id, first);
    },

    unsearchable: async (userId) => (await stepsOf(userId)).documents,

    progress: async (userId) => {
      const [{ model, isPaused, documents }, state] = await Promise.all([
        stepsOf(userId),
        queue.state().catch(() => undefined),
      ]);
      const isQueueWorking = !!state?.isRedisRunning && state.isWorkerRunning;
      return {
        problem: state?.problem ?? null,
        model,
        isPaused,
        isQueueWorking,
        documents,
      };
    },

    search: async (userId, question) => {
      const { problem, model, pieces } = await reader.search(userId, question);
      // The names come from our own records, so only files of this person can appear.
      const own = new Map((await records.list(userId)).map((one) => [one.id, one]));
      const results = pieces.flatMap(({ documentId, page, text }) => {
        const file = own.get(documentId);
        if (!file) return [];
        return [{ documentId, name: file.name, kind: file.kind, page, text }];
      });
      return { problem, model, results };
    },

    retry: async (userId, id) => {
      await find(userId, id);
      const document = await records.retry(userId, id);
      if (!document) {
        throw new AppError(409, 'NO_RETRY', 'Trying again would change nothing here.');
      }
      jobs.wake();
      return document;
    },

    delete: async (userId, id) => {
      const document = await records.markDeleting(userId, id);
      if (!document) throw notFound();
      // From here on nobody sees it any more. If cleaning up fails or takes long, the
      // background work finishes it, also after a restart.
      const cleaning = jobs.clean(document).catch((error: unknown) => {
        logger.warn({ err: error, documentId: id }, 'deleting goes on later');
      });
      await Promise.race([cleaning, wait(DELETE_WAIT_MS, undefined, { ref: false })]);
    },
  };
}

const notFound = () =>
  new AppError(404, 'DOCUMENT_NOT_FOUND', 'This document does not exist.');

const tooMany = () =>
  new AppError(
    409,
    'TOO_MANY_FILES',
    `You can keep ${MAX_FILES} files. Delete one that you do not need.`,
  );

const noRoom = () =>
  new AppError(
    409,
    'NO_ROOM',
    'Your files may take up 1 GB together. Delete some that you do not need.',
  );
