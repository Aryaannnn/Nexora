import type { Document, ReadResult } from '@assistant/contracts';
import { ObjectId, type Db, type Filter } from 'mongodb';

interface DocumentRecord {
  _id: string; // Also the name of the file in the store.
  userId: ObjectId;
  name: string;
  kind: Document['kind'];
  size: number;
  /**
   * Two of these are never shown. "uploading": the file is not in its place yet.
   * "deleting": the person has already said goodbye to it.
   */
  status: Document['status'] | 'uploading' | 'deleting';
  problem: Document['problem'];
  pageCount: number | null;
  emptyPages: number | null;
  /** True when the AI service knows that it should make this file searchable. */
  isPrepared?: boolean;
  /** How often reading was begun without an end. */
  tries: number;
  createdAt: Date;
}

export type NewDocument = Pick<DocumentRecord, 'name' | 'kind' | 'size'> & { id: string };

/** A file that the background work deals with. */
export interface Job {
  id: string;
  userId: string;
  name: string;
  kind: Document['kind'];
  tries: number;
}

export interface DocumentsRepository {
  // For requests. Each needs the user's ID, so forgetting the owner is impossible.
  /** The record comes before the file, so that no file is ever without a record. */
  add: (userId: string, document: NewDocument) => Promise<void>;
  /** The file is in its place and may be read. */
  open: (userId: string, id: string) => Promise<Document>;
  list: (userId: string) => Promise<Document[]>;
  find: (userId: string, id: string) => Promise<Document | undefined>;
  /** Ready files that the AI service has not heard about yet. */
  unprepared: (userId: string) => Promise<string[]>;
  usage: (userId: string) => Promise<{ files: number; bytes: number }>;
  /** Hides it. The background work then removes everything that belongs to it. */
  markDeleting: (userId: string, id: string) => Promise<Job | undefined>;

  // For the background work, which serves everybody. A job carries its owner along.
  /** Takes the file that has waited longest. */
  claim: () => Promise<Job | undefined>;
  finish: (job: Job, result: Result) => Promise<void>;
  /** A try that was nobody's fault does not count. */
  putBack: (job: Job, countsAsTry: boolean) => Promise<void>;
  /** Files that were being read or uploaded when the computer stopped. */
  recover: (maxTries: number, startedAt: Date) => Promise<void>;
  listDeleting: () => Promise<Job[]>;
  remove: (job: Job) => Promise<void>;
  listUnprepared: () => Promise<Job[]>;
  markPrepared: (job: Job) => Promise<void>;
}

type Result = Pick<Document, 'problem'> & Pick<ReadResult, 'pageCount' | 'emptyPages'>;

/** The only file that reads or writes the records of documents. */
export function createDocumentsRepository(db: Db): DocumentsRepository {
  const documents = db.collection<DocumentRecord>('documents');

  let indexes: Promise<unknown> | undefined;
  function ensureIndexes(): Promise<unknown> {
    indexes ??= documents
      .createIndexes([
        { key: { userId: 1, createdAt: -1 } },
        { key: { status: 1, createdAt: 1 } },
      ])
      .catch((error: unknown) => {
        indexes = undefined; // The next upload tries again.
        throw error;
      });
    return indexes;
  }

  const visible = (userId: string): Filter<DocumentRecord> => ({
    userId: new ObjectId(userId),
    status: { $nin: ['uploading', 'deleting'] },
  });
  const jobFilter = ({ id, userId }: Job): Filter<DocumentRecord> => ({
    _id: id,
    userId: new ObjectId(userId),
  });

  return {
    add: async (userId, { id, ...fields }) => {
      await ensureIndexes();
      await documents.insertOne({
        ...{ _id: id, userId: new ObjectId(userId), ...fields, status: 'uploading' },
        ...{ problem: null, pageCount: null, emptyPages: null, tries: 0 },
        createdAt: new Date(),
      });
    },

    open: async (userId, id) => {
      const record = await documents.findOneAndUpdate(
        { _id: id, userId: new ObjectId(userId), status: 'uploading' },
        { $set: { status: 'waiting' } },
        { returnDocument: 'after' },
      );
      if (!record) throw new Error('the record of this upload is gone');
      return toDocument(record);
    },

    list: async (userId) => {
      const found = documents.find(visible(userId)).sort({ createdAt: -1 });
      return (await found.toArray()).map(toDocument);
    },

    find: async (userId, id) => {
      const record = await documents.findOne({ ...visible(userId), _id: id });
      return record ? toDocument(record) : undefined;
    },

    unprepared: async (userId) => {
      const filter = { ...UNPREPARED, userId: new ObjectId(userId) };
      return (await documents.find(filter).toArray()).map(({ _id }) => _id);
    },

    // Also counts files that are being deleted, because they still take up space.
    usage: async (userId) => {
      const [sum] = await documents
        .aggregate<{ files: number; bytes: number }>([
          { $match: { userId: new ObjectId(userId) } },
          { $group: { _id: null, files: { $sum: 1 }, bytes: { $sum: '$size' } } },
        ])
        .toArray();
      return { files: sum?.files ?? 0, bytes: sum?.bytes ?? 0 };
    },

    markDeleting: async (userId, id) => {
      const record = await documents.findOneAndUpdate(
        { _id: id, userId: new ObjectId(userId), status: { $ne: 'deleting' } },
        { $set: { status: 'deleting' } },
      );
      return record ? toJob(record) : undefined;
    },

    claim: async () => {
      // Finding and marking is one step, so no file is ever read twice at once.
      const record = await documents.findOneAndUpdate(
        { status: 'waiting' },
        { $set: { status: 'reading' }, $inc: { tries: 1 } },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      );
      return record ? toJob(record) : undefined;
    },

    // The status is part of these filters: a file that was deleted meanwhile stays so.
    finish: async (job, { problem, pageCount, emptyPages }) => {
      const fields = problem
        ? { status: 'failed' as const, problem }
        : { status: 'ready' as const, problem, pageCount, emptyPages };
      await documents.updateOne(
        { ...jobFilter(job), status: 'reading' },
        { $set: fields },
      );
    },

    putBack: async (job, countsAsTry) => {
      await documents.updateOne(
        { ...jobFilter(job), status: 'reading' },
        { $set: { status: 'waiting' }, $inc: { tries: countsAsTry ? 0 : -1 } },
      );
    },

    recover: async (maxTries, startedAt) => {
      await documents.updateMany(
        { status: 'uploading', createdAt: { $lt: startedAt } },
        { $set: { status: 'deleting' } },
      );
      await documents.updateMany(
        { status: 'reading', tries: { $gte: maxTries } },
        { $set: { status: 'failed', problem: 'gave-up' } },
      );
      await documents.updateMany({ status: 'reading' }, { $set: { status: 'waiting' } });
    },

    listDeleting: async () =>
      (await documents.find({ status: 'deleting' }).toArray()).map(toJob),

    remove: async (job) => {
      await documents.deleteOne({ ...jobFilter(job), status: 'deleting' });
    },

    listUnprepared: async () => (await documents.find(UNPREPARED).toArray()).map(toJob),

    markPrepared: async (job) => {
      await documents.updateOne(jobFilter(job), { $set: { isPrepared: true } });
    },
  };
}

const UNPREPARED: Filter<DocumentRecord> = {
  status: 'ready',
  isPrepared: { $ne: true },
};

const toJob = ({ _id, userId, name, kind, tries }: DocumentRecord): Job => ({
  ...{ id: _id, userId: userId.toHexString(), name, kind, tries },
});

function toDocument(record: DocumentRecord): Document {
  const { _id, name, kind, size, status, problem, pageCount, emptyPages } = record;
  if (status === 'uploading' || status === 'deleting') {
    throw new Error('this document must not be shown');
  }
  return {
    ...{ id: _id, name, kind, size, status, problem, pageCount, emptyPages },
    createdAt: record.createdAt.toISOString(),
  };
}
