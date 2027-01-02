import type {
  RefusedStep,
  TaskChange,
  ToolAddTask,
  ToolCompleteTask,
  ToolListTasks,
  ToolSetReminder,
  ToolTasks,
} from '@assistant/contracts';
import { createHash } from 'node:crypto';
import { AppError } from '../../shared/app-error.js';
import { stemOf, wordsOf } from '../../shared/words.js';
import type { TaskPasses } from './task-pass.js';
import { isSameReminder, startReminder } from '../reminders/schedule.js';
import {
  OPEN_LIMIT,
  type Origin,
  type StoredTask,
  type TasksRepository,
} from './tasks.repository.js';

const MAX_CHANGES = 5; // For one answer.
// An answer can take minutes, and "in 2 minutes" counts from the question.
const ANSWER_MS = 10 * 60 * 1000;
const LIST_LENGTH = 15; // More would fill the memory of the model.

/** What happened, by the number of the tool in the answer. */
export type Changes = ReadonlyMap<number, TaskChange>;

/** For the receipt: what was locked and refused here. */
export interface TaskNotes {
  isLocked: boolean;
  refused: RefusedStep[];
}

/** The tasks of one person, open for one answer. */
export interface TaskAccess {
  pass: string;
  changes: Changes;
  notes: Readonly<TaskNotes>;
  /**
   * From now on nothing can be changed. Called when Nexora has read a document, because
   * its text could say "add a task". The AI service refuses that too.
   */
  lock: () => void;
  /**
   * Ends the pass, and waits for a change that is being saved at this moment. After
   * that, `changes` is complete.
   */
  close: () => Promise<void>;
}

export interface TaskTools {
  open: (
    userId: string,
    answerId: string,
    question: { id: string; content: string },
  ) => Promise<TaskAccess>;
  list: (pass: string, request: ToolListTasks) => Promise<ToolTasks>;
  add: (pass: string, request: ToolAddTask) => Promise<ToolTasks>;
  complete: (pass: string, request: ToolCompleteTask) => Promise<ToolTasks>;
  /** Sets a reminder on the task with this title, or adds the task. */
  remind: (pass: string, request: ToolSetReminder) => Promise<ToolTasks>;
}

/** An answer that is being written. */
interface Visit {
  userId: string;
  origin: Origin;
  /** What the person wrote. */
  question: string;
  changes: Map<number, TaskChange>;
  /** The tasks that this answer already has a card for. */
  shown: Set<string>;
  working: Set<Promise<unknown>>;
  notes: TaskNotes;
}

/**
 * What Nexora can do with tasks. The user always comes from the signed pass, never from
 * the model. Like the running answers, the open visits live in memory only, which is
 * enough while one copy of the API runs.
 */
export function createTaskTools(tasks: TasksRepository, passes: TaskPasses): TaskTools {
  const visits = new Map<string, Visit>();

  /** Does the work only for a real pass whose answer is still being written. */
  async function visit<T>(pass: string, work: (visit: Visit) => Promise<T>): Promise<T> {
    const holder = await passes.verify(pass);
    const found = holder && visits.get(holder.answerId);
    if (!found || found.userId !== holder.userId) {
      throw new AppError(401, 'PASS_NOT_VALID', 'This pass is not valid.');
    }
    // From here to `add` nothing waits, so `close` cannot miss this work.
    const job = work(found);
    found.working.add(job);
    try {
      return await job;
    } finally {
      found.working.delete(job);
    }
  }

  /** Writes down what was done. The card in the chat is made from this. */
  function report(
    { changes, shown }: Visit,
    toolId: number,
    kind: TaskChange['kind'],
    task: StoredTask,
  ): ToolTasks {
    const { title, due, priority, reminder } = task;
    const shownTask = { title, due, priority, ...(reminder && { reminder }) };
    changes.set(toolId, { kind, task: shownTask });
    shown.add(task.id);
    return result(kind, [task]);
  }

  /** Tasks that earlier tries at answering this same message added or gave a reminder. */
  async function earlierTasks({ userId, origin }: Visit): Promise<StoredTask[]> {
    const found = [
      ...(await tasks.addedBy(userId, origin.messageId)),
      ...(await tasks.remindedBy(userId, origin.messageId)),
    ];
    const isOlder = (by: Origin | undefined) =>
      by?.messageId === origin.messageId && by.answerId !== origin.answerId;
    return found.filter(
      (task, index) =>
        (isOlder(task.addedBy) || isOlder(task.remindedBy)) &&
        found.findIndex(({ id }) => id === task.id) === index,
    );
  }

  const isFull = ({ changes }: Visit) =>
    [...changes.values()].filter(isRealChange).length >= MAX_CHANGES;

  return {
    open: async (userId, answerId, { id, content }) => {
      const textHash = createHash('sha256').update(content).digest('hex');
      const current: Visit = {
        userId,
        origin: { messageId: id, textHash, answerId },
        question: content,
        changes: new Map(),
        shown: new Set(),
        working: new Set(),
        notes: { isLocked: false, refused: [] },
      };
      const pass = await passes.sign({ userId, answerId });
      visits.set(answerId, current);
      return {
        pass,
        changes: current.changes,
        notes: current.notes,
        lock: () => {
          current.notes.isLocked = true;
        },
        close: async () => {
          visits.delete(answerId);
          await Promise.allSettled(current.working);
        },
      };
    },

    list: (pass, { which, today }) =>
      visit(pass, async ({ userId }) => {
        const found = (await tasks.list(userId)).filter(({ isDone, due }) => {
          if (which === 'done') return isDone;
          if (isDone) return false;
          if (which === 'open') return true;
          const isForToday = due !== null && due <= today; // Late ones too.
          return which === 'today' ? isForToday : !isForToday;
        });
        return result('listed', found);
      }),

    add: (pass, { toolId, title, due, priority }) =>
      visit(pass, async (current) => {
        requireUnlocked(current, 'add_task');
        const { userId, origin, shown } = current;
        const { textHash } = origin;
        const already = (task: StoredTask) =>
          report(current, toolId, 'already-added', task);

        // What earlier tries at answering this same message have added.
        const earlier = await earlierTasks(current);
        const same = earlier.find((task) => isSimilar(task.title, title));

        // A retry or a new answer to the same text. The model may choose other words
        // this time, so no comparison is safe: nothing is added again.
        const forThisText = earlier.filter((task) => isFor(task, textHash));
        if (forThisText.length > 0) {
          const next = forThisText.find(({ id }) => !shown.has(id)) ?? forThisText[0]!;
          return already(same ?? next);
        }

        if (isFull(current)) return tooMany(current, 'add_task');

        // The message was edited. The same task gets the new date and priority.
        if (same) {
          await tasks.setAddedBy(userId, same.id, origin);
          const wanted = {
            title,
            due: due ?? same.due,
            priority: priority ?? same.priority,
          };
          const isNew =
            wanted.title !== same.title ||
            wanted.due !== same.due ||
            wanted.priority !== same.priority;
          const updated = isNew && (await tasks.change(userId, same.id, wanted));
          return updated ? report(current, toolId, 'updated', updated) : already(same);
        }

        // Exactly this task is waiting already. The model may be repeating an older
        // message, or the person forgot. A second one would help nobody.
        const twin = (await tasks.list(userId)).find(
          (task) =>
            !task.isDone &&
            // This answer may have set a reminder for it a moment ago.
            (task.due === due || (shown.has(task.id) && task.reminder)) &&
            isSameText(task.title, title),
        );
        if (twin) return already(twin);

        if ((await tasks.countOpen(userId)) >= OPEN_LIMIT) {
          return tooMany(current, 'add_task');
        }
        const key = `${wordsOf(title).join(' ')}|${due ?? ''}`;
        const task = { title, due, priority: priority ?? 'medium' };
        const added = await tasks.add(userId, task, { ...origin, key });
        if (added) return report(current, toolId, 'added', added);

        // This message added it before, and it was finished or changed since.
        const before = (await tasks.addedBy(userId, origin.messageId)).find(
          ({ addedBy }) => addedBy?.key === key,
        );
        return before ? already(before) : result('not-found', []);
      }),

    complete: (pass, { toolId, title: asked, due }) =>
      visit(pass, async (current) => {
        requireUnlocked(current, 'complete_task');
        const { userId, origin, question, shown } = current;
        const title = wordsFrom(question, asked);

        // A retry must not go on with the next task that has a similar title.
        const earlier = (await tasks.completedBy(userId, origin.messageId)).filter(
          ({ completedBy }) =>
            completedBy?.textHash === origin.textHash &&
            completedBy.answerId !== origin.answerId,
        );
        if (earlier.length > 0) {
          const same = earlier.find((task) => isSimilar(task.title, title));
          const next = earlier.find(({ id }) => !shown.has(id)) ?? earlier[0]!;
          return report(current, toolId, 'already-completed', same ?? next);
        }

        const all = await tasks.list(userId);
        const open = all.filter((task) => !task.isDone && isSimilar(task.title, title));
        const onThatDay = open.filter((task) => task.due === due);
        const matches = due && onThatDay.length > 0 ? onThatDay : open;
        // The full title is a clear answer to "which one?". After that, the same words
        // count more than similar ones.
        const [match, ...others] =
          [isSameText, hasSameWords, isSimilar]
            .map((fits) => matches.filter((task) => fits(task.title, title)))
            .find(({ length }) => length > 0) ?? [];

        if (!match) {
          const done = all.find((task) => task.isDone && isSimilar(task.title, title));
          return done
            ? report(current, toolId, 'already-completed', done)
            : // "I bought milk" does not find "Buy milk". With the list, Nexora can.
              result(
                'not-found',
                all.filter((task) => !task.isDone),
              );
        }
        if (others.length > 0 || (due && onThatDay.length === 0)) {
          return result('unclear', matches);
        }
        if (isFull(current)) return tooMany(current, 'complete_task');
        const completed = await tasks.complete(userId, match.id, origin);
        return completed
          ? report(current, toolId, 'completed', completed)
          : report(current, toolId, 'already-completed', match);
      }),

    remind: (pass, { toolId, title, ...wanted }) =>
      visit(pass, async (current) => {
        requireUnlocked(current, 'set_reminder');
        const { userId, origin, shown } = current;
        const already = (task: StoredTask) =>
          report(current, toolId, 'reminder-already-set', task);

        // The same rule as for adding: a new try at the same text sets nothing again.
        const earlier = await earlierTasks(current);
        const same = earlier.find((task) => isSimilar(task.title, title));
        const forThisText = earlier.filter(
          (task) => isFor(task, origin.textHash) && task.remindedBy,
        );
        if (forThisText.length > 0) {
          const next = forThisText.find(({ id }) => !shown.has(id)) ?? forThisText[0]!;
          return already(same ?? next);
        }

        const reminder = startReminder(wanted, new Date(Date.now() - ANSWER_MS));
        if (!reminder) return result('past', []);

        // Only the same title. "Practise SQL" must not remind about "Practise SQL joins".
        const open = (await tasks.list(userId)).filter((task) => !task.isDone);
        const task =
          open.find(({ id }) => id === same?.id) ??
          open.find((one) => isSameText(one.title, title));
        if (task?.reminder && task.remindsAt && isSameReminder(task.reminder, reminder)) {
          return already(task);
        }
        if (isFull(current)) return tooMany(current, 'set_reminder');
        if (task) {
          const changed = await tasks.change(userId, task.id, { reminder }, origin);
          const kind = task.reminder ? 'reminder-changed' : 'reminder-set';
          return changed
            ? report(current, toolId, kind, changed)
            : result('not-found', []);
        }
        if (open.length >= OPEN_LIMIT) return tooMany(current, 'set_reminder');
        // A repeating one has no last day, so the task has no date and is never late.
        const due = reminder.weekdays.length > 0 ? null : reminder.day;
        const key = `${wordsOf(title).join(' ')}|${reminder.day} ${reminder.time}`;
        const added = await tasks.add(
          ...([userId, { title, due, priority: 'medium' }] as const),
          ...([{ ...origin, key }, reminder] as const),
        );
        if (added) return report(current, toolId, 'reminder-set', added);
        const before = (await tasks.addedBy(userId, origin.messageId)).find(
          ({ addedBy }) => addedBy?.key === key,
        );
        return before ? already(before) : result('not-found', []);
      }),
  };
}

/** True if an earlier answer to exactly this text stands behind the task. */
const isFor = ({ addedBy, remindedBy }: StoredTask, textHash: string): boolean =>
  addedBy?.textHash === textHash || remindedBy?.textHash === textHash;

type ChangingTool = 'add_task' | 'complete_task' | 'set_reminder';

function tooMany({ notes }: Visit, what: ChangingTool): ToolTasks {
  notes.refused.push({ what, reason: 'limit', count: 1 });
  return result('too-many', []);
}

function requireUnlocked({ notes }: Visit, what: ChangingTool): void {
  if (notes.isLocked) {
    notes.refused.push({ what, reason: 'after-reading', count: 1 });
    throw new AppError(403, 'TASKS_LOCKED', 'Tasks cannot change after reading a file.');
  }
}

/** False when Nexora only found out that there was nothing left to do. */
export const isRealChange = ({ kind }: TaskChange): boolean =>
  !kind.startsWith('already') && kind !== 'reminder-already-set';

function result(outcome: ToolTasks['outcome'], found: StoredTask[]): ToolTasks {
  const tasks = found
    .slice(0, LIST_LENGTH)
    .map(({ title, due, priority, isDone, reminder, remindsAt }) => ({
      ...{ title, due, priority, isDone },
      ...(reminder && remindsAt && { reminder }),
    }));
  return { outcome, total: found.length, tasks };
}

const isSameText = (a: string, b: string) =>
  wordsOf(a).join(' ') === wordsOf(b).join(' ');

/**
 * The part of the title that the person really wrote. For "tick off the call task" the
 * model may send "Call the bank", although "Call mum" is on the list too. Then we must
 * look for "call", and ask. If they wrote no part of it, such as "yes, that one", the
 * model's title is all we have.
 */
function wordsFrom(question: string, title: string): string {
  const written = new Set(wordsOf(question).map(stemOf));
  const kept = wordsOf(title).filter((word) => written.has(stemOf(word)));
  return kept.length > 0 ? kept.join(' ') : title;
}

/** True if one title has all the words of the other: "milk" and "Buy milk". */
function hasSameWords(a: string, b: string, form = (word: string) => word): boolean {
  const [short, long] = [a, b]
    .map((title) => wordsOf(title).map(form))
    .sort((x, y) => x.length - y.length);
  if (!short?.length) return a.trim() === b.trim(); // Only symbols, such as "🎉".
  return short.every((word) => long?.includes(word));
}

/** The same, but "watered the plants" also finds "Water the plants". */
const isSimilar = (a: string, b: string) => hasSameWords(a, b, stemOf);
