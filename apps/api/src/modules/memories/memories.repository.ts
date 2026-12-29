import type { AddMemory, ChangeMemory, Memory } from '@assistant/contracts';
import { randomUUID } from 'node:crypto';
import { ObjectId, type Db } from 'mongodb';

interface MemoryDocument {
  _id: string;
  userId: ObjectId;
  text: string;
  type: Memory['type'];
  isPaused: boolean;
  createdAt: Date;
  changedAt: Date | null;
}

/** One for each person who has used the switch. Its ID is the user's ID. */
interface SettingsDocument {
  _id: ObjectId;
  isOn: boolean;
}

/** Every function needs the user's ID, so forgetting to check the owner is impossible. */
export interface MemoriesRepository {
  /** The newest first. */
  list: (userId: string) => Promise<Memory[]>;
  /** Returns undefined if the person already has `limit` memories. */
  add: (userId: string, memory: AddMemory, limit: number) => Promise<Memory | undefined>;
  change: (
    userId: string,
    id: string,
    changes: ChangeMemory,
  ) => Promise<Memory | undefined>;
  /** Returns false if there was nothing to delete. */
  delete: (userId: string, id: string) => Promise<boolean>;
  deleteAll: (userId: string) => Promise<void>;
  isOn: (userId: string) => Promise<boolean>;
  setOn: (userId: string, isOn: boolean) => Promise<void>;
}

/** The only file that reads or writes memories. */
export function createMemoriesRepository(db: Db): MemoriesRepository {
  const memories = db.collection<MemoryDocument>('memories');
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

  return {
    list: async (userId) => {
      const found = await memories
        .find(ownedBy(userId))
        .sort({ createdAt: -1, _id: 1 })
        .toArray();
      return found.map(toMemory);
    },

    add: async (userId, { text, type }, limit) => {
      await ensureIndex();
      const memory: MemoryDocument = {
        _id: randomUUID(),
        ...ownedBy(userId),
        text,
        type,
        isPaused: false,
        createdAt: new Date(),
        changedAt: null,
      };
      await memories.insertOne(memory);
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
        { $set: { ...changes, ...(isEdit && { changedAt: new Date() }) } },
        { returnDocument: 'after' },
      );
      return changed ? toMemory(changed) : undefined;
    },

    delete: async (userId, id) => {
      const { deletedCount } = await memories.deleteOne(owned(userId, id));
      return deletedCount === 1;
    },

    deleteAll: async (userId) => {
      await memories.deleteMany(ownedBy(userId));
    },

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
