import type { AddMemory, ChangeMemory, Memory } from '@assistant/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { MongoServerError, ObjectId, type Db } from 'mongodb';
import { keyOf } from './own-words.js';

/** What a memory is about, as numbers, and the model that made them. */
export interface Vector {
  model: string;
  vector: number[];
}

interface MemoryDocument {
  _id: string;
  userId: ObjectId;
  text: string;
  type: Memory['type'];
  isPaused: boolean;
  createdAt: Date;
  changedAt: Date | null;
  /** Missing until it is needed, and after a change of the text. */
  embedding?: Vector;
}

/** One for each person who has used the switch. Its ID is the user's ID. */
interface SettingsDocument {
  _id: ObjectId;
  isOn: boolean;
}

/** A suggestion that got a "No thanks". Not its text, only a fingerprint. */
interface DeclinedDocument {
  _id: string;
  userId: ObjectId;
}

const DUPLICATE_KEY = 11000; // MongoDB's error number for breaking a unique index.

/** Every function needs the user's ID, so forgetting to check the owner is impossible. */
export interface MemoriesRepository {
  /** The newest first. */
  list: (userId: string) => Promise<Memory[]>;
  /**
   * Returns undefined if the person already has `limit` memories. With an ID that exists
   * already, it adds nothing and returns that memory.
   */
  add: (
    userId: string,
    memory: AddMemory & { id?: string },
    limit: number,
  ) => Promise<Memory | undefined>;
  change: (
    userId: string,
    id: string,
    changes: ChangeMemory,
  ) => Promise<Memory | undefined>;
  /** Returns false if there was nothing to delete. */
  delete: (userId: string, id: string) => Promise<boolean>;
  deleteAll: (userId: string) => Promise<void>;
  /** What earlier questions have prepared, by the ID of the memory. */
  vectors: (userId: string) => Promise<Map<string, Vector>>;
  /** Does nothing if the text was changed or deleted meanwhile. */
  setVector: (
    userId: string,
    memory: Pick<Memory, 'id' | 'text'>,
    vector: Vector,
  ) => Promise<void>;
  /** Remembers that this text must not be suggested again. */
  decline: (userId: string, text: string) => Promise<void>;
  wasDeclined: (userId: string, text: string) => Promise<boolean>;
  isOn: (userId: string) => Promise<boolean>;
  setOn: (userId: string, isOn: boolean) => Promise<void>;
}

/** The only file that reads or writes memories. */
export function createMemoriesRepository(db: Db): MemoriesRepository {
  const memories = db.collection<MemoryDocument>('memories');
  const declined = db.collection<DeclinedDocument>('declinedMemories');
  const settings = db.collection<SettingsDocument>('memorySettings');

  let index: Promise<string> | undefined;
  function ensureIndex(): Promise<string> {
    index ??= memories
      .createIndex({ userId: 1, createdAt: -1 })
      .catch((error: unknown) => {
        index = undefined; // The next memory tries again.
        throw error;
      });
    return index;
  }

  const ownedBy = (userId: string) => ({ userId: new ObjectId(userId) });
  /** The filter for one memory. It always includes the owner. */
  const owned = (userId: string, id: string) => ({ _id: id, ...ownedBy(userId) });

  const fingerprint = (userId: string, text: string) =>
    createHash('sha256')
      .update(`${userId} ${keyOf(text)}`)
      .digest('hex');

  return {
    list: async (userId) => {
      const found = await memories
        .find(ownedBy(userId), { projection: { embedding: 0 } })
        .sort({ createdAt: -1, _id: 1 })
        .toArray();
      return found.map(toMemory);
    },

    add: async (userId, { id = randomUUID(), text, type }, limit) => {
      await ensureIndex();
      const memory: MemoryDocument = {
        _id: id,
        ...ownedBy(userId),
        text,
        type,
        isPaused: false,
        createdAt: new Date(),
        changedAt: null,
      };
      try {
        await memories.insertOne(memory);
      } catch (error) {
        if (!(error instanceof MongoServerError) || error.code !== DUPLICATE_KEY)
          throw error;
        const existing = await memories.findOne(owned(userId, id));
        return existing ? toMemory(existing) : undefined;
      }
      // Counted afterwards, so that two requests at once cannot both take the last place.
      if ((await memories.countDocuments(ownedBy(userId))) > limit) {
        await memories.deleteOne(owned(userId, memory._id));
        return undefined;
      }
      return toMemory(memory);
    },

    change: async (userId, id, changes) => {
      const isEdit = changes.text !== undefined || changes.type !== undefined;
      const changed = await memories.findOneAndUpdate(
        owned(userId, id),
        {
          $set: { ...changes, ...(isEdit && { changedAt: new Date() }) },
          ...(changes.text !== undefined && { $unset: { embedding: '' } }),
        },
        { returnDocument: 'after', projection: { embedding: 0 } },
      );
      return changed ? toMemory(changed) : undefined;
    },

    delete: async (userId, id) => {
      const { deletedCount } = await memories.deleteOne(owned(userId, id));
      return deletedCount === 1;
    },

    deleteAll: async (userId) => {
      await memories.deleteMany(ownedBy(userId));
      await declined.deleteMany(ownedBy(userId));
    },

    vectors: async (userId) => {
      const found = await memories
        .find({ ...ownedBy(userId), embedding: { $exists: true } })
        .project<{ _id: string; embedding: Vector }>({ embedding: 1 })
        .toArray();
      return new Map(found.map(({ _id, embedding }) => [_id, embedding]));
    },

    setVector: async (userId, { id, text }, embedding) => {
      await memories.updateOne({ ...owned(userId, id), text }, { $set: { embedding } });
    },

    decline: async (userId, text) => {
      await declined.updateOne(
        { _id: fingerprint(userId, text) },
        { $setOnInsert: ownedBy(userId) },
        { upsert: true },
      );
    },

    wasDeclined: async (userId, text) =>
      (await declined.countDocuments({ _id: fingerprint(userId, text) })) > 0,

    isOn: async (userId) =>
      (await settings.findOne({ _id: new ObjectId(userId) }))?.isOn ?? true,

    setOn: async (userId, isOn) => {
      const _id = new ObjectId(userId);
      await settings.updateOne({ _id }, { $set: { isOn } }, { upsert: true });
    },
  };
}

function toMemory(document: MemoryDocument): Memory {
  const { _id, text, type, isPaused, createdAt, changedAt } = document;
  return {
    id: _id,
    text,
    type,
    isPaused,
    createdAt: createdAt.toISOString(),
    changedAt: changedAt?.toISOString() ?? null,
  };
}
