import type { AnswerReminder, DueReminders } from '@assistant/contracts';
import type { StoredTask, TasksRepository } from '../tasks/tasks.repository.js';
import {
  doneForNow,
  ringNow,
  seenAt,
  tenMinutesLater,
  tomorrow,
  type Schedule,
} from './schedule.js';

const TRIES = 5; // More than one only if something else changes it at the same moment.

export interface RemindersService {
  /** For the worker: notes for everybody what is due now. */
  ringDue: () => Promise<void>;
  /** What the bell of this person shows. */
  list: (userId: string) => Promise<DueReminders>;
  /** A reminder that was answered already, for example in another tab, stays as it is. */
  answer: (
    userId: string,
    ringId: string,
    action: AnswerReminder['action'],
  ) => Promise<DueReminders>;
}

/**
 * Finds what is due and keeps the answers. MongoDB is the only memory, so switching the
 * computer off loses nothing. Redis has no part in this.
 */
export function createRemindersService(
  tasks: TasksRepository,
  now = () => new Date(),
): RemindersService {
  async function ring(userId?: string): Promise<void> {
    const moment = now();
    for (const { owner, id, reminder } of await tasks.dueReminders(moment, userId)) {
      // If somebody was faster, it has come already, and this does nothing.
      await tasks.replaceReminder(owner, id, reminder, ringNow(reminder, moment));
    }
  }

  async function list(userId: string): Promise<DueReminders> {
    // The page looks for itself too, so reminders come even if the worker is off.
    await ring(userId);
    const moment = now();
    const found = await tasks.ringing(userId);
    const due = await Promise.all(
      found.map(async ({ id, title, schedule }) => {
        const seen = seenAt(schedule, moment);
        if (seen !== schedule) await tasks.replaceReminder(userId, id, schedule, seen);
        return toDue(title, seen);
      }),
    );
    due.sort((a, b) => b.at.localeCompare(a.at));
    const nextAt = await tasks.nextReminder(userId);
    return { due, nextAt: nextAt?.toISOString() ?? null };
  }

  function after(schedule: Schedule, action: AnswerReminder['action']) {
    if (action === 'later') return tenMinutesLater(schedule, now());
    if (action === 'tomorrow') return tomorrow(schedule, now());
    return schedule.weekdays.length > 0 ? doneForNow(schedule) : 'finished';
  }

  return {
    ringDue: () => ring(),
    list,
    answer: async (userId, ringId, action) => {
      for (let one = 0; one < TRIES; one += 1) {
        const found = (await tasks.ringing(userId)).find(
          ({ schedule }) => schedule.ring?.id === ringId,
        );
        if (!found) break;
        const { id, schedule } = found;
        const next = after(schedule, action);
        if (await tasks.replaceReminder(userId, id, schedule, next)) break;
      }
      return list(userId);
    },
  };
}

function toDue(title: StoredTask['title'], { ring, weekdays }: Schedule) {
  if (!ring) throw new Error('this reminder has not come yet');
  const { id, at, times, isMissed } = ring;
  return {
    ...{ id, title, at: at.toISOString(), times },
    ...{ isMissed: isMissed ?? false, isRepeating: weekdays.length > 0 },
  };
}
