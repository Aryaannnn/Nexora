import type {
  EmailDraft,
  MemoryCard,
  Message,
  Receipt,
  Source,
  StudyPlan,
  ToolUse,
} from '@assistant/contracts';
import { MongoServerError, ObjectId, type Db } from 'mongodb';

interface MessageDocument {
  _id: string;
  userId: ObjectId;
  conversationId: string;
  role: Message['role'];
  content: string;
  isCutOff: boolean;
  /** Missing on messages from before answers could be stopped. */
  isStopped?: boolean;
  /** Missing on messages from before there were tools. */
  tools?: ToolUse[];
  /** Missing on messages from before answers could use documents. */
  sources?: Source[];
  /** Only on questions: "auto", "all" or the ID of the chosen file. */
  documents?: string;
  /** Only on questions, and only if they were said in voice mode. */
  isSpoken?: boolean;
  /** Only on answers: the memories that were given to the model. */
  memories?: string[];
  /** Missing on messages from before there were receipts. */
  receipt?: Receipt;
  createdAt: Date;
  /** Only on answers: the message that this one answers. */
  answerTo?: string;
}

export interface StoredMessage {
  id: string;
  role: Message['role'];
  content: string;
  isCutOff: boolean;
  isStopped: boolean;
  tools: ToolUse[];
  sources: Source[];
  documents?: string;
  isSpoken?: boolean;
  memories?: string[];
  receipt?: Receipt;
  createdAt: Date;
}

export type NewMessage = StoredMessage & { answerTo?: string };

interface CardPlace {
  conversationId: string;
  messageId: string;
  toolId: number;
}

/** A plan that the person said yes to, but whose tasks may not all be saved yet. */
export interface PlanToAdd {
  messageId: string;
  toolId: number;
  plan: StudyPlan;
  /** The message that asked for the plan. */
  questionId: string;
}

/** As with conversations, every function needs the user's ID. */
export interface MessagesRepository {
  /** Returns false if this message, or an answer to the same question, exists. */
  add: (userId: string, conversationId: string, message: NewMessage) => Promise<boolean>;
  /** The newest messages of a conversation, oldest first. */
  list: (userId: string, conversationId: string) => Promise<StoredMessage[]>;
  find: (
    userId: string,
    conversationId: string,
    id: string,
  ) => Promise<StoredMessage | undefined>;
  findAnswer: (
    userId: string,
    conversationId: string,
    questionId: string,
  ) => Promise<StoredMessage | undefined>;
  /** Puts a new answer in the place of an old one, in a single step. */
  replaceAnswer: (
    userId: string,
    conversationId: string,
    answer: StoredMessage,
  ) => Promise<void>;
  /** Changes the text of a question and removes every message after it. */
  replaceQuestion: (
    userId: string,
    conversationId: string,
    question: StoredMessage,
  ) => Promise<void>;
  /** For a try that gave no answer. It stays with the question. */
  setReceipt: (
    userId: string,
    conversationId: string,
    questionId: string,
    receipt: Receipt,
  ) => Promise<void>;
  /** The receipt of this person's newest try, in any chat. */
  latestReceipt: (userId: string) => Promise<Receipt | undefined>;
  /** Returns false if the draft has another version now. */
  changeEmail: (
    userId: string,
    place: CardPlace,
    version: number,
    email: EmailDraft,
  ) => Promise<boolean>;
  /** Returns false if the plan has another version now, or is not waiting any more. */
  changePlan: (
    userId: string,
    place: CardPlace,
    version: number,
    plan: StudyPlan,
  ) => Promise<boolean>;
  /** Returns false if another card is there now, or it is not waiting any more. */
  changeMemory: (
    userId: string,
    place: CardPlace,
    memoryId: string,
    card: MemoryCard,
  ) => Promise<boolean>;
  /** Removes a memory, or all if no ID is given, from cards and links. */
  forgetMemory: (userId: string, memoryId?: string) => Promise<void>;
  findPlansToAdd: (userId: string) => Promise<PlanToAdd[]>;
  markPlanAdded: (userId: string, messageId: string, toolId: number) => Promise<void>;
  /** Keeps the name and page of the file, but nothing of what was in it. */
  removeQuotes: (userId: string, documentId: string) => Promise<void>;
  deleteAll: (userId: string, conversationId: string) => Promise<void>;
}

const LIST_LIMIT = 200;
const DUPLICATE_KEY = 11000; // MongoDB's error number for breaking a unique index.

/** The only file that reads or writes messages. */
export function createMessagesRepository(db: Db): MessagesRepository {
  const messages = db.collection<MessageDocument>('messages');

  let indexes: Promise<string[]> | undefined;
  function ensureIndexes(): Promise<string[]> {
    indexes ??= messages
      .createIndexes([
        { key: { userId: 1, conversationId: 1, createdAt: 1 } },
        {
          // A question can have only one answer, whatever goes wrong elsewhere.
          key: { answerTo: 1 },
          unique: true,
          partialFilterExpression: { answerTo: { $exists: true } },
        },
        {
          // Nearly always empty, so looking for unfinished plans costs almost nothing.
          key: { userId: 1, 'tools.plan.status': 1 },
          partialFilterExpression: { 'tools.plan.status': 'adding' },
        },
        {
          key: { userId: 1, 'sources.documentId': 1 },
          partialFilterExpression: { 'sources.documentId': { $exists: true } },
        },
        {
          key: { userId: 1, memories: 1 },
          partialFilterExpression: { memories: { $exists: true } },
        },
        {
          key: { userId: 1, 'tools.memory.memoryId': 1 },
          partialFilterExpression: { 'tools.memory.memoryId': { $exists: true } },
        },
        {
          key: { userId: 1, 'receipt.finishedAt': -1 },
          partialFilterExpression: { 'receipt.finishedAt': { $exists: true } },
        },
      ])
      .catch((error: unknown) => {
        indexes = undefined; // The next message tries again.
        throw error;
      });
    return indexes;
  }

  /** The filter for one conversation's messages. It always includes the owner. */
  const owned = (userId: string, conversationId: string) => ({
    userId: new ObjectId(userId),
    conversationId,
  });

  return {
    add: async (userId, conversationId, { id, ...message }) => {
      await ensureIndexes();
      try {
        await messages.insertOne({
          _id: id,
          ...owned(userId, conversationId),
          ...message,
        });
        return true;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) {
          return false;
        }
        throw error;
      }
    },

    list: async (userId, conversationId) => {
      const newestFirst = await messages
        .find(owned(userId, conversationId))
        .sort({ createdAt: -1 })
        .limit(LIST_LIMIT)
        .toArray();
      return newestFirst.reverse().map(toStored);
    },

    find: async (userId, conversationId, id) => {
      const message = await messages.findOne({
        ...owned(userId, conversationId),
        _id: id,
      });
      return message ? toStored(message) : undefined;
    },

    findAnswer: async (userId, conversationId, questionId) => {
      const answer = await messages.findOne({
        ...owned(userId, conversationId),
        answerTo: questionId,
      });
      return answer ? toStored(answer) : undefined;
    },

    replaceAnswer: async (userId, conversationId, { id, role: _role, ...changes }) => {
      await messages.updateOne(
        { ...owned(userId, conversationId), _id: id, role: 'assistant' },
        { $set: changes },
      );
    },

    replaceQuestion: async (userId, conversationId, { id, content, createdAt }) => {
      const chat = owned(userId, conversationId);
      // In this order: if the computer fails in between, the chat ends with the old
      // question. The other way round, old answers would follow the new question.
      await messages.bulkWrite([
        { deleteMany: { filter: { ...chat, createdAt: { $gt: createdAt } } } },
        {
          updateOne: {
            filter: { ...chat, _id: id, role: 'user' },
            // The receipt was about the old text. The new one was typed.
            update: { $set: { content }, $unset: { receipt: '', isSpoken: '' } },
          },
        },
      ]);
    },

    setReceipt: async (userId, conversationId, questionId, receipt) => {
      await messages.updateOne(
        { ...owned(userId, conversationId), _id: questionId, role: 'user' },
        { $set: { receipt } },
      );
    },

    latestReceipt: async (userId) => {
      const newest = await messages.findOne(
        { userId: new ObjectId(userId), 'receipt.finishedAt': { $exists: true } },
        { sort: { 'receipt.finishedAt': -1 }, projection: { receipt: 1 } },
      );
      return newest?.receipt;
    },

    // Checking and changing is one step in each of these, so of two requests at the same
    // moment only one gets through.
    changeEmail: async (userId, place, version, email) => {
      const { matchedCount } = await messages.updateOne(
        {
          ...owned(userId, place.conversationId),
          _id: place.messageId,
          tools: { $elemMatch: { id: place.toolId, 'email.version': version } },
        },
        { $set: { 'tools.$.email': email } },
      );
      return matchedCount === 1;
    },

    changePlan: async (userId, place, version, plan) => {
      const { matchedCount } = await messages.updateOne(
        {
          ...owned(userId, place.conversationId),
          _id: place.messageId,
          tools: {
            $elemMatch: {
              id: place.toolId,
              'plan.version': version,
              'plan.status': 'waiting',
            },
          },
        },
        { $set: { 'tools.$.plan': plan } },
      );
      return matchedCount === 1;
    },

    changeMemory: async (userId, place, memoryId, card) => {
      const { matchedCount } = await messages.updateOne(
        {
          ...owned(userId, place.conversationId),
          _id: place.messageId,
          tools: {
            $elemMatch: {
              id: place.toolId,
              'memory.memoryId': memoryId,
              'memory.status': 'waiting',
            },
          },
        },
        { $set: { 'tools.$.memory': card } },
      );
      return matchedCount === 1;
    },

    forgetMemory: async (userId, memoryId) => {
      const mine = { userId: new ObjectId(userId) };
      const id = memoryId ?? { $ne: null };
      // A waiting card only has the ID that its memory would get.
      const card = { 'one.memory.memoryId': id, 'one.memory.status': { $ne: 'waiting' } };
      await messages.updateMany(
        { ...mine, memories: memoryId ?? { $exists: true } },
        memoryId ? { $pull: { memories: memoryId } } : { $unset: { memories: '' } },
      );
      await messages.updateMany(
        { ...mine, 'tools.memory.memoryId': id },
        { $set: { 'tools.$[one].memory.status': 'deleted' } },
        { arrayFilters: [{ ...card, 'one.memory.status': 'saved' }] },
      );
      await messages.updateMany(
        { ...mine, 'tools.memory.memoryId': id },
        { $set: { 'tools.$[one].memory.memoryId': null } },
        { arrayFilters: [card] },
      );
    },

    findPlansToAdd: async (userId) => {
      const found = await messages
        .find({ userId: new ObjectId(userId), 'tools.plan.status': 'adding' })
        .toArray();
      return found.flatMap(({ _id, tools = [], answerTo }) =>
        tools.flatMap(({ id, plan }) =>
          plan?.status === 'adding'
            ? [{ messageId: _id, toolId: id, plan, questionId: answerTo ?? _id }]
            : [],
        ),
      );
    },

    markPlanAdded: async (userId, messageId, toolId) => {
      await messages.updateOne(
        {
          userId: new ObjectId(userId),
          _id: messageId,
          tools: { $elemMatch: { id: toolId, 'plan.status': 'adding' } },
        },
        { $set: { 'tools.$.plan.status': 'added' } },
      );
    },

    removeQuotes: async (userId, documentId) => {
      await messages.updateMany(
        { userId: new ObjectId(userId), 'sources.documentId': documentId },
        { $set: { 'sources.$[one].quote': null, 'sources.$[one].isDeleted': true } },
        { arrayFilters: [{ 'one.documentId': documentId }] },
      );
    },

    deleteAll: async (userId, conversationId) => {
      await messages.deleteMany(owned(userId, conversationId));
    },
  };
}

function toStored(document: MessageDocument): StoredMessage {
  const { _id, role, content, isCutOff, createdAt } = document;
  const { isStopped = false, tools = [], sources = [] } = document;
  const { documents, isSpoken, memories, receipt } = document;
  return {
    ...{ id: _id, role, content, isCutOff, isStopped, tools, sources, createdAt },
    ...(documents !== undefined && { documents }),
    ...(isSpoken && { isSpoken }),
    ...(memories !== undefined && { memories }),
    ...(receipt !== undefined && { receipt }),
  };
}
