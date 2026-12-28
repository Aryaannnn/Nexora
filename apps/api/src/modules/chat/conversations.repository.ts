import { randomUUID } from 'node:crypto';
import { ObjectId, type Db } from 'mongodb';

interface ConversationDocument {
  _id: string;
  userId: ObjectId;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  /** Present while an answer is being written. See startAnswer. */
  answer?: { id: string; until: Date };
}

export interface StoredConversation {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  isAnswering: boolean;
}

/** Every function needs the user's ID, so forgetting to check the owner is impossible. */
export interface ConversationsRepository {
  create: (userId: string) => Promise<StoredConversation>;
  /** The most recently used ones, newest first. */
  list: (userId: string) => Promise<StoredConversation[]>;
  find: (userId: string, id: string) => Promise<StoredConversation | undefined>;
  rename: (
    userId: string,
    id: string,
    title: string,
  ) => Promise<StoredConversation | undefined>;
  /** Gives a title to a conversation that does not have its own yet. */
  setFirstTitle: (userId: string, id: string, title: string) => Promise<void>;
  /** Returns false if there was nothing to delete. */
  delete: (userId: string, id: string) => Promise<boolean>;
  /** Returns the answer's ID, or undefined if another answer is being written. */
  startAnswer: (userId: string, id: string) => Promise<string | undefined>;
  finishAnswer: (userId: string, id: string, answerId: string) => Promise<void>;
}

export const NEW_TITLE = 'New chat';
const LIST_LIMIT = 100;
// Longer than the 290 seconds we wait for the AI service. It matters only if the API
// stops in the middle of an answer: after this time the conversation works again.
const ANSWER_LIMIT_MS = 5 * 60 * 1000;

/** The only file that reads or writes conversations. */
export function createConversationsRepository(db: Db): ConversationsRepository {
  const conversations = db.collection<ConversationDocument>('conversations');

  let index: Promise<string> | undefined;
  function ensureIndex(): Promise<string> {
    index ??= conversations
      .createIndex({ userId: 1, updatedAt: -1 })
      .catch((error: unknown) => {
        index = undefined; // The next conversation tries again.
        throw error;
      });
    return index;
  }

  /** The filter for one conversation. It always includes the owner. */
  const owned = (userId: string, id: string) => ({
    _id: id,
    userId: new ObjectId(userId),
  });

  return {
    create: async (userId) => {
      await ensureIndex();
      const now = new Date();
      const conversation = {
        _id: randomUUID(),
        userId: new ObjectId(userId),
        title: NEW_TITLE,
        createdAt: now,
        updatedAt: now,
      };
      await conversations.insertOne(conversation);
      return toStored(conversation);
    },

    list: async (userId) => {
      const found = await conversations
        .find({ userId: new ObjectId(userId) })
        .sort({ updatedAt: -1 })
        .limit(LIST_LIMIT)
        .toArray();
      return found.map(toStored);
    },

    find: async (userId, id) => {
      const found = await conversations.findOne(owned(userId, id));
      return found ? toStored(found) : undefined;
    },

    rename: async (userId, id, title) => {
      const renamed = await conversations.findOneAndUpdate(
        owned(userId, id),
        { $set: { title } },
        { returnDocument: 'after' },
      );
      return renamed ? toStored(renamed) : undefined;
    },

    setFirstTitle: async (userId, id, title) => {
      await conversations.updateOne(
        { ...owned(userId, id), title: NEW_TITLE },
        { $set: { title } },
      );
    },

    delete: async (userId, id) => {
      const { deletedCount } = await conversations.deleteOne(owned(userId, id));
      return deletedCount === 1;
    },

    startAnswer: async (userId, id) => {
      const now = new Date();
      const answer = {
        id: randomUUID(),
        until: new Date(now.getTime() + ANSWER_LIMIT_MS),
      };
      // Checking and marking is one step, so two requests cannot both get through.
      const { matchedCount } = await conversations.updateOne(
        {
          ...owned(userId, id),
          $or: [{ answer: { $exists: false } }, { 'answer.until': { $lte: now } }],
        },
        { $set: { answer, updatedAt: now } },
      );
      return matchedCount === 1 ? answer.id : undefined;
    },

    finishAnswer: async (userId, id, answerId) => {
      await conversations.updateOne(
        { ...owned(userId, id), 'answer.id': answerId },
        { $unset: { answer: '' }, $set: { updatedAt: new Date() } },
      );
    },
  };
}

function toStored(document: ConversationDocument): StoredConversation {
  const { _id, title, createdAt, updatedAt, answer } = document;
  const isAnswering = answer !== undefined && answer.until > new Date();
  return { id: _id, title, createdAt, updatedAt, isAnswering };
}
