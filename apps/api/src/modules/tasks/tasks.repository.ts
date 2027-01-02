import type { AddTask, ChangeTask, PlanStep, Reminder, Task } from '@assistant/contracts';
import { randomUUID } from 'node:crypto';
import type { Schedule } from '../reminders/schedule.js';
import { MongoServerError, ObjectId, type Db } from 'mongodb';

/** The chat message that made Nexora change a task. */
export interface Origin {
  messageId: string;
  /** A fingerprint of its text. It shows whether the message was edited since. */
  textHash: string;
  /** Every try at answering the message has its own ID. */
  answerId: string;
}

interface TaskDocument {
  _id: string;
  userId: ObjectId;
  title: string;
  due: string | null;
  priority: Task['priority'];
  isDone: boolean;
  createdAt: Date;
  completedAt: Date | null;
  /** Only on tasks that Nexora added. `key` is the title and date it asked for. */
  addedBy?: Origin & { key: string };
  /** Only on tasks that Nexora completed. */
  completedBy?: Origin;
  /** Only on tasks with a reminder. */
  reminder?: Schedule;
  /** Only if Nexora set the reminder. */
  remindedBy?: Origin;
  /** Only on tasks from a study plan: the chat message that asked for the plan. */
  planFrom?: string;
}

export interface StoredTask extends Task {
  addedBy?: Origin & { key: string };
  completedBy?: Origin;
  remindedBy?: Origin;
  /** The reminder with everything that it still has to do. */
  schedule?: Schedule;
}

/** What changes in a task. Its reminder is worked out already. */
export type TaskChanges = Omit<ChangeTask, 'reminder'> & { reminder?: Schedule | null };

/** Every function needs the user's ID, so forgetting to check the owner is impossible. */
export interface TasksRepository {
  /** All open tasks, and the ones that were finished last. */
  list: (userId: string) => Promise<StoredTask[]>;
  countOpen: (userId: string) => Promise<number>;
  /** Returns undefined if this message has already added the same task. */
  add: (
    userId: string,
    task: Omit<AddTask, 'reminder'>,
    addedBy?: StoredTask['addedBy'],
    reminder?: Schedule,
  ) => Promise<StoredTask | undefined>;
  change: (
    userId: string,
    id: string,
    changes: TaskChanges,
    remindedBy?: Origin,
  ) => Promise<StoredTask | undefined>;
  /** Returns undefined if it is gone, or was completed a moment ago. */
  complete: (userId: string, id: string, by: Origin) => Promise<StoredTask | undefined>;
  /** Notes that another answer, to the edited message, now stands behind this task. */
  setAddedBy: (userId: string, id: string, origin: Origin) => Promise<void>;
  /** Returns false if there was nothing to delete. */
  delete: (userId: string, id: string) => Promise<boolean>;
  /** Adds a task for each step. Steps that are tasks already stay as they are. */
  addPlan: (userId: string, steps: PlanStep[], questionId: string) => Promise<void>;
  hasPlanFrom: (userId: string, questionId: string) => Promise<boolean>;
  addedBy: (userId: string, messageId: string) => Promise<StoredTask[]>;
  completedBy: (userId: string, messageId: string) => Promise<StoredTask[]>;
  /** Tasks with a reminder that this message made Nexora set. */
  remindedBy: (userId: string, messageId: string) => Promise<StoredTask[]>;

  /** Everyone's, or those of one person. */
  dueReminders: (
    now: Date,
    userId?: string,
  ) => Promise<{ owner: string; id: string; reminder: Schedule }[]>;
  /** Reminders that have come and wait for an answer. */
  ringing: (userId: string) => Promise<(StoredTask & { schedule: Schedule })[]>;
  nextReminder: (userId: string) => Promise<Date | undefined>;
  /** Returns false if the reminder has changed meanwhile, or the task is done or gone. */
  replaceReminder: (
    userId: string,
    id: string,
    before: Schedule,
    after: Schedule | 'finished',
  ) => Promise<boolean>;
}

export const OPEN_LIMIT = 500;
const DONE_LIMIT = 100;
const DUE_LIMIT = 500; // At once. The rest comes a few seconds later.
const DUPLICATE_KEY = 11000; // MongoDB's error number for breaking a unique index.

/** The only file that reads or writes tasks. */
export function createTasksRepository(db: Db): TasksRepository {
  const tasks = db.collection<TaskDocument>('tasks');

  let indexes: Promise<string[]> | undefined;
  function ensureIndexes(): Promise<string[]> {
    indexes ??= tasks
      .createIndexes([
        { key: { userId: 1, isDone: 1, completedAt: -1 } },
        {
          // One message can add a task only once, whatever goes wrong elsewhere.
          key: { userId: 1, 'addedBy.messageId': 1, 'addedBy.key': 1 },
          unique: true,
          partialFilterExpression: { 'addedBy.messageId': { $exists: true } },
        },
        {
          // The worker looks here every few seconds.
          key: { 'reminder.wakeAt': 1 },
          partialFilterExpression: { 'reminder.wakeAt': { $type: 'date' } },
        },
      ])
      .catch((error: unknown) => {
        indexes = undefined; // The next task tries again.
        throw error;
      });
    return indexes;
  }

  const ownedBy = (userId: string) => ({ userId: new ObjectId(userId) });
  /** The filter for one task. It always includes the owner. */
  const owned = (userId: string, id: string) => ({ _id: id, ...ownedBy(userId) });

  return {
    list: async (userId) => {
      const [open, done] = await Promise.all([
        tasks
          .find({ ...ownedBy(userId), isDone: false })
          .limit(OPEN_LIMIT)
          .toArray(),
        tasks
          .find({ ...ownedBy(userId), isDone: true })
          .sort({ completedAt: -1 })
          .limit(DONE_LIMIT)
          .toArray(),
      ]);
      return [...open.sort(byDue), ...done].map(toStored);
    },

    countOpen: (userId) => tasks.countDocuments({ ...ownedBy(userId), isDone: false }),

    add: async (userId, { title, due, priority }, addedBy, reminder) => {
      await ensureIndexes();
      const task: TaskDocument = {
        _id: randomUUID(),
        ...ownedBy(userId),
        title,
        due,
        priority,
        isDone: false,
        createdAt: new Date(),
        completedAt: null,
        ...(addedBy && { addedBy }),
        ...(reminder && { reminder }),
        ...(reminder && addedBy && { remindedBy: originOf(addedBy) }),
      };
      try {
        await tasks.insertOne(task);
        return toStored(task);
      } catch (error) {
        if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) {
          return undefined;
        }
        throw error;
      }
    },

    change: async (userId, id, { reminder, ...changes }, remindedBy) => {
      const { isDone } = changes;
      // A finished task never reminds, and an opened one does not begin again.
      const isOff = isDone === true || (reminder ?? null) === null;
      const isNew = !isOff && reminder;
      const isCleared = isDone !== undefined || reminder !== undefined;
      // `remindedBy` stays. Otherwise a new answer to the same message could bring back
      // a reminder that the person has changed or taken away.
      const unset = {
        // An open task was not completed by anyone.
        ...(isDone === false && { completedBy: '' as const }),
        ...(isCleared && !isNew && { reminder: '' as const }),
      };
      if (isNew) await ensureIndexes();
      const changed = await tasks.findOneAndUpdate(
        owned(userId, id),
        {
          $set: {
            ...changes,
            ...(isDone !== undefined && { completedAt: isDone ? new Date() : null }),
            ...(isNew && { reminder }),
            ...(isNew && remindedBy && { remindedBy }),
          },
          ...(Object.keys(unset).length > 0 && { $unset: unset }),
        },
        { returnDocument: 'after' },
      );
      return changed ? toStored(changed) : undefined;
    },

    complete: async (userId, id, completedBy) => {
      const completed = await tasks.findOneAndUpdate(
        { ...owned(userId, id), isDone: false },
        {
          $set: { isDone: true, completedAt: new Date(), completedBy },
          $unset: { reminder: '' },
        },
        { returnDocument: 'after' },
      );
      return completed ? toStored(completed) : undefined;
    },

    setAddedBy: async (userId, id, { textHash, answerId }) => {
      await tasks.updateOne(
        { ...owned(userId, id), addedBy: { $exists: true } },
        { $set: { 'addedBy.textHash': textHash, 'addedBy.answerId': answerId } },
      );
    },

    delete: async (userId, id) => {
      const { deletedCount } = await tasks.deleteOne(owned(userId, id));
      return deletedCount === 1;
    },

    addPlan: async (userId, steps, questionId) => {
      const createdAt = new Date();
      await tasks.bulkWrite(
        steps.map(({ id, title, due }) => ({
          updateOne: {
            filter: owned(userId, id),
            update: {
              $setOnInsert: {
                ...{ title, due, priority: 'medium' as const, isDone: false },
                ...{ createdAt, completedAt: null, planFrom: questionId },
              },
            },
            upsert: true,
          },
        })),
      );
    },

    hasPlanFrom: async (userId, questionId) =>
      (await tasks.findOne({ ...ownedBy(userId), planFrom: questionId })) !== null,

    addedBy: async (userId, messageId) => {
      const found = await tasks
        .find({ ...ownedBy(userId), 'addedBy.messageId': messageId })
        .sort({ createdAt: 1 })
        .toArray();
      return found.map(toStored);
    },

    completedBy: async (userId, messageId) => {
      const found = await tasks
        .find({ ...ownedBy(userId), 'completedBy.messageId': messageId })
        .sort({ completedAt: 1 })
        .toArray();
      return found.map(toStored);
    },

    remindedBy: async (userId, messageId) => {
      const found = await tasks
        .find({ ...ownedBy(userId), 'remindedBy.messageId': messageId })
        .sort({ createdAt: 1 })
        .toArray();
      return found.map(toStored);
    },

    dueReminders: async (now, userId) => {
      await ensureIndexes();
      const found = await tasks
        .find({
          ...(userId !== undefined && ownedBy(userId)),
          ...{ isDone: false, 'reminder.wakeAt': { $lte: now } },
        })
        .sort({ 'reminder.wakeAt': 1 })
        .limit(DUE_LIMIT)
        .toArray();
      return found.flatMap(({ _id, userId: owner, reminder }) =>
        reminder ? { owner: owner.toHexString(), id: _id, reminder } : [],
      );
    },

    ringing: async (userId) => {
      const found = await tasks
        .find({
          ...ownedBy(userId),
          isDone: false,
          'reminder.ring.id': { $exists: true },
        })
        .toArray();
      return found.flatMap((task) =>
        task.reminder ? { ...toStored(task), schedule: task.reminder } : [],
      );
    },

    nextReminder: async (userId) => {
      const next = await tasks
        .find({
          ...ownedBy(userId),
          ...{ isDone: false, 'reminder.wakeAt': { $type: 'date' } },
        })
        .sort({ 'reminder.wakeAt': 1 })
        .limit(1)
        .next();
      return next?.reminder?.wakeAt ?? undefined;
    },

    replaceReminder: async (userId, id, before, after) => {
      const { matchedCount } = await tasks.updateOne(
        {
          ...owned(userId, id),
          ...{ isDone: false, 'reminder.version': before.version },
        },
        after === 'finished'
          ? {
              $set: { isDone: true, completedAt: new Date() },
              $unset: { reminder: '' },
            }
          : { $set: { reminder: after } },
      );
      return matchedCount === 1;
    },
  };
}

const originOf = ({ messageId, textHash, answerId }: Origin): Origin => ({
  ...{ messageId, textHash, answerId },
});

const URGENCY = { high: 0, medium: 1, low: 2 };

/** The earliest date first, tasks without a date last. */
function byDue(a: TaskDocument, b: TaskDocument): number {
  return (
    (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
    URGENCY[a.priority] - URGENCY[b.priority] ||
    a.createdAt.getTime() - b.createdAt.getTime()
  );
}

function toStored(document: TaskDocument): StoredTask {
  const { _id, title, due, priority, isDone, addedBy, completedBy } = document;
  const { reminder: schedule, remindedBy } = document;
  return {
    id: _id,
    title,
    due,
    priority,
    isDone,
    ...(addedBy && { addedBy }),
    ...(completedBy && { completedBy }),
    ...(remindedBy && { remindedBy }),
    ...(schedule && { schedule, reminder: toReminder(schedule) }),
    ...(schedule?.wakeAt && { remindsAt: schedule.wakeAt.toISOString() }),
  };
}

const toReminder = ({ day, time, timeZone, weekdays }: Schedule): Reminder => ({
  ...{ day, time, timeZone, weekdays },
});
