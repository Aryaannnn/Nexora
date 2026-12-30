import type {
  Document,
  DocumentJob,
  JobReply,
  OrderedJob,
  ReportJob,
} from '@assistant/contracts';
import { ObjectId, type Db, type Filter, type UpdateFilter } from 'mongodb';
import { randomUUID } from 'node:crypto';

/** How long the worker may be silent before somebody else gets the document. */
export const LEASE_MS = 60_000;
/** How long to wait after the first, second and third failure. Then we give up. */
export const PAUSES_MS = [10_000, 60_000, 300_000];
/** Ollama or its model is missing. The file only waits, and that is not a try. */
const AWAY_MS = 15_000;
const MAX_TRIES = PAUSES_MS.length + 1;
const MAX_JOBS_AT_ONCE = 500;
/** New files go first in the queue. One that still waits after this has lost its job. */
const READ_SOON_MS = 120_000;
/** Trying again could end differently here. A locked file stays locked. */
const WORTH_ANOTHER_TRY: Document['problem'][] = ['gave-up', 'too-hard'];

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
  /** The embedding model with which this file was made searchable. */
  searchedWith?: string;
  /** The one with which that did not work, also after several tries. */
  searchFailedWith?: string;
  /** How often the current step was begun without an end. */
  tries: number;
  /** When a job was put into the queue. It may have got lost, so this is only a hint. */
  orderedAt?: Date;
  /** The worker that has the document now. Whoever knows the token may go on. */
  lease?: { token: string; until: Date };
  /** Not before this moment. */
  retryAt?: Date;
  createdAt: Date;
}

export type NewDocument = Pick<DocumentRecord, 'name' | 'kind' | 'size'> & { id: string };

/** Enough to remove everything that belongs to a file. */
export interface OwnedDocument {
  id: string;
  userId: string;
}

export interface DocumentsRepository {
  // For requests. Each needs the user's ID, so forgetting the owner is impossible.
  /** The record comes before the file, so that no file is ever without a record. */
  add: (userId: string, document: NewDocument) => Promise<void>;
  /** The file is in its place and may be read. */
  open: (userId: string, id: string) => Promise<Document>;
  list: (userId: string) => Promise<Document[]>;
  find: (userId: string, id: string) => Promise<Document | undefined>;
  /** Files that can be read, but not yet searched with this model. */
  unsearchable: (
    userId: string,
    model: string,
  ) => Promise<{ id: string; hasFailed: boolean }[]>;
  /** Undefined if another try would change nothing. */
  retry: (userId: string, id: string) => Promise<Document | undefined>;
  usage: (userId: string) => Promise<{ files: number; bytes: number }>;
  /** Hides it. The background work then removes everything that belongs to it. */
  markDeleting: (userId: string, id: string) => Promise<OwnedDocument | undefined>;

  // For the background work, which serves everybody. A job carries its owner along.
  /** Unfinished documents that nobody has, and that have no job or have lost it. */
  due: (model: string, lostBefore?: Date) => Promise<OrderedJob[]>;
  markOrdered: (ids: string[]) => Promise<void>;
  /** When a pause or the time of a silent worker ends next. */
  nextMoment: () => Promise<Date | undefined>;
  /** Reserves the document for a short time, so that no two jobs have it at once. */
  claim: (id: string, model: string) => Promise<DocumentJob | undefined>;
  report: (id: string, report: ReportJob) => Promise<JobReply['order']>;
  /** Uploads that were cut off when the computer stopped. */
  recover: (startedAt: Date) => Promise<void>;
  listDeleting: () => Promise<OwnedDocument[]>;
  /** Does nothing while the worker still has the document. */
  remove: (document: OwnedDocument) => Promise<void>;
}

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

  /** After too many tries, a document is not given out again. */
  async function giveUp(id: string, model: string): Promise<void> {
    const worn = { _id: id, ...FREE(new Date()), tries: { $gte: MAX_TRIES } };
    await documents.updateOne(
      { ...worn, status: { $in: ['waiting', 'reading'] } },
      { $set: { status: 'failed', problem: 'gave-up', tries: 0 }, $unset: NOBODY },
    );
    await documents.updateOne(
      { ...worn, status: 'ready' },
      { $set: { searchFailedWith: model, tries: 0 }, $unset: NOBODY },
    );
  }

  /** What the end of a job changes. */
  function changesAfter(
    record: DocumentRecord,
    { state, model, result, hasProgress }: ReportJob,
  ): Partial<DocumentRecord> {
    const tries = hasProgress ? 1 : record.tries;
    const isReading = record.status === 'reading';
    const goesOn = isReading ? { status: 'waiting' as const } : {};
    if (state === 'read' && isReading && result) {
      const { problem, pageCount, emptyPages } = result;
      return problem
        ? { status: 'failed', problem, tries: 0 }
        : { status: 'ready', problem, pageCount, emptyPages, tries: 0 };
    }
    if (state === 'prepared' && !isReading) return { searchedWith: model, tries: 0 };
    if (state === 'paused') return { ...goesOn, tries: 0 };
    if (state === 'away') {
      const retryAt = new Date(Date.now() + AWAY_MS);
      return { ...goesOn, retryAt, tries: tries - 1 };
    }
    const pause = PAUSES_MS[tries - 1];
    if (pause !== undefined) {
      return { ...goesOn, tries, retryAt: new Date(Date.now() + pause) };
    }
    return isReading
      ? { status: 'failed', problem: 'gave-up', tries: 0 }
      : { searchFailedWith: model, tries: 0 };
  }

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

    unsearchable: async (userId, model) => {
      const filter = { status: 'ready' as const, searchedWith: { $ne: model } };
      const found = documents.find({ ...filter, userId: new ObjectId(userId) });
      return (await found.toArray()).map(({ _id, searchFailedWith }) => ({
        ...{ id: _id, hasFailed: searchFailedWith === model },
      }));
    },

    retry: async (userId, id) => {
      const mine = { _id: id, userId: new ObjectId(userId) };
      const after = { returnDocument: 'after' as const };
      const record =
        (await documents.findOneAndUpdate(
          { ...mine, status: 'failed', problem: { $in: WORTH_ANOTHER_TRY } },
          { $set: { status: 'waiting', problem: null, tries: 0 }, $unset: NOBODY },
          after,
        )) ??
        (await documents.findOneAndUpdate(
          { ...mine, status: 'ready', searchFailedWith: { $exists: true } },
          { $set: { tries: 0 }, $unset: { ...NOBODY, searchFailedWith: true } },
          after,
        ));
      return record ? toDocument(record) : undefined;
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
        { $set: { status: 'deleting' }, $unset: { retryAt: true } },
      );
      return record ? toOwned(record) : undefined;
    },

    due: async (model, lostBefore) => {
      const lost = new Date(Date.now() - READ_SOON_MS);
      const unfinished: Filter<DocumentRecord>[] = [
        { status: { $in: ['waiting', 'reading'] } },
        { status: 'ready', ...needsPreparing(model) },
      ];
      const notOrdered: Filter<DocumentRecord>[] = [
        { orderedAt: { $exists: false } },
        { status: 'waiting', orderedAt: { $lt: lost } },
        ...(lostBefore ? [{ orderedAt: { $lt: lostBefore } }] : []),
      ];
      const found = await documents
        .find({
          $and: [{ ...FREE(new Date()), $or: unfinished }, { $or: notOrdered }],
        })
        .sort({ createdAt: 1 })
        .limit(MAX_JOBS_AT_ONCE)
        .toArray();
      return found.map(({ _id, status }) => ({
        documentId: _id,
        step: status === 'ready' ? 'prepare' : 'read',
      }));
    },

    markOrdered: async (ids) => {
      await documents.updateMany(
        { _id: { $in: ids } },
        { $set: { orderedAt: new Date() } },
      );
    },

    nextMoment: async () => {
      const now = new Date();
      const [lease, retry] = await Promise.all([
        documents
          .find({ 'lease.until': { $gt: now } })
          .sort({ 'lease.until': 1 })
          .next(),
        documents
          .find({ retryAt: { $gt: now } })
          .sort({ retryAt: 1 })
          .next(),
      ]);
      const moments = [lease?.lease?.until, retry?.retryAt].filter((one) => !!one);
      return moments.sort((one, other) => one.getTime() - other.getTime())[0];
    },

    claim: async (id, model) => {
      await giveUp(id, model);
      const token = randomUUID();
      const free = { _id: id, ...FREE(new Date()) };
      const lease = { token, until: new Date(Date.now() + LEASE_MS) };
      const update = (status: 'reading' | 'ready'): UpdateFilter<DocumentRecord> => ({
        ...{ $set: { status, lease }, $inc: { tries: 1 } },
        $unset: { retryAt: true, orderedAt: true },
      });
      // Finding and marking is one step, so no document is ever given to two jobs.
      const record =
        (await documents.findOneAndUpdate(
          { ...free, status: { $in: ['waiting', 'reading'] } },
          update('reading'),
          { returnDocument: 'after' },
        )) ??
        (await documents.findOneAndUpdate(
          { ...free, status: 'ready', ...needsPreparing(model) },
          update('ready'),
          { returnDocument: 'after' },
        ));
      if (!record) {
        // This job is used up, for example because it came during a pause.
        await documents.updateOne(
          { _id: id, retryAt: { $exists: true } },
          { $unset: { orderedAt: true } },
        );
        return undefined;
      }
      const { userId, kind, name, status } = record;
      return {
        ...{ documentId: id, userId: userId.toHexString(), kind, title: name, token },
        step: status === 'reading' ? 'read' : 'prepare',
      };
    },

    report: async (id, report) => {
      const record = await documents.findOne({ _id: id });
      if (!record) return 'gone';
      const isDeleted = record.status === 'deleting';
      if (record.lease?.token !== report.token) return isDeleted ? 'gone' : 'lost';
      const held = { _id: id, 'lease.token': report.token };

      if (report.state !== 'working') {
        // The status is part of the filter: what was deleted meanwhile stays so.
        const { matchedCount } = await documents.updateOne(
          { ...held, status: record.status },
          {
            ...(!isDeleted && { $set: changesAfter(record, report) }),
            $unset: { lease: true, orderedAt: true },
          },
        );
        if (matchedCount > 0) return isDeleted ? 'gone' : 'go-on';
        await documents.updateOne(held, { $unset: { lease: true } });
        return 'gone';
      }

      const until = new Date(Date.now() + LEASE_MS);
      await documents.updateOne(held, {
        $set: { 'lease.until': until, ...(report.hasProgress && { tries: 1 }) },
      });
      if (isDeleted) return 'gone';
      if (record.status !== 'ready') return 'go-on';
      // Reading takes seconds and preparing can take an hour, so reading goes first.
      const next = { status: 'waiting' as const, ...FREE(new Date()) };
      return (await documents.findOne(next)) ? 'pause' : 'go-on';
    },

    recover: async (startedAt) => {
      await documents.updateMany(
        { status: 'uploading', createdAt: { $lt: startedAt } },
        { $set: { status: 'deleting' } },
      );
    },

    listDeleting: async () =>
      (await documents.find({ status: 'deleting', ...FREE(new Date()) }).toArray()).map(
        toOwned,
      ),

    remove: async ({ id, userId }) => {
      await documents.deleteOne({
        ...{ _id: id, userId: new ObjectId(userId), status: 'deleting' },
        ...FREE(new Date()),
      });
    },
  };
}

/** Nobody has it, and no pause is running. */
const FREE = (now: Date) => ({
  $and: [
    { $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: now } }] },
    { $or: [{ retryAt: { $exists: false } }, { retryAt: { $lte: now } }] },
  ],
});

const NOBODY = { lease: true, retryAt: true, orderedAt: true } as const;

const needsPreparing = (model: string) => ({
  searchedWith: { $ne: model },
  searchFailedWith: { $ne: model },
});

const toOwned = ({ _id, userId }: DocumentRecord): OwnedDocument => ({
  ...{ id: _id, userId: userId.toHexString() },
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
