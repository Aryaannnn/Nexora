import type { Reminder } from '@assistant/contracts';
import { addDays, momentOf, wallClock, weekdayOf } from '../../shared/zoned-time.js';

const MINUTE_MS = 60 * 1000;
const LATER_MS = 10 * MINUTE_MS;
const MISSED_MS = 2 * MINUTE_MS;
const YEARS_AHEAD_MS = 5 * 365 * 24 * 60 * MINUTE_MS;

/**
 * A reminder as it is saved with its task. Nothing here changes by itself. Each function
 * below returns a new one, and it is saved only if the old one is still there. So two
 * tabs, or the worker and a tab, can never do the same step twice.
 */
export interface Schedule extends Reminder {
  /** New after each change. */
  version: string;
  /** When it comes by its own plan. Null after the only time. */
  next: Date | null;
  /** When it comes again, because the person pressed "10 minutes later" or "Tomorrow". */
  again: Date | null;
  /** The earlier one of the two. The search for what is due looks here. */
  wakeAt: Date | null;
  /** It has come, and nobody has answered yet. */
  ring: { id: string; at: Date; times: number; isMissed: boolean | null } | null;
}

type Change = Partial<Pick<Schedule, 'day' | 'next' | 'again' | 'ring'>>;

function changed(schedule: Omit<Schedule, 'wakeAt' | 'version'>, change: Change) {
  const all = { ...schedule, ...change };
  const moments = [all.next, all.again].filter((moment) => moment !== null);
  const wakeAt =
    moments.length > 0
      ? new Date(Math.min(...moments.map((moment) => moment.getTime())))
      : null;
  return { ...all, wakeAt, version: crypto.randomUUID() };
}

/** Undefined if this time is over, or years away. */
export function startReminder(
  { day, time, timeZone, weekdays }: Reminder,
  notBefore: Date,
): Schedule | undefined {
  const days = [...new Set(weekdays)].sort((a, b) => a - b);
  const reminder = { day, time, timeZone, weekdays: days };
  const next =
    days.length === 0
      ? momentOf(day, time, timeZone, notBefore)
      : firstFrom(reminder, day, new Date(notBefore.getTime() - 1));
  if (next < notBefore || next.getTime() > notBefore.getTime() + YEARS_AHEAD_MS) {
    return undefined;
  }
  return changed(
    { ...reminder, next, again: null, ring: null },
    { day: dayOf(next, reminder) },
  );
}

/** Notes that it has come. Times that nobody saw become one reminder, not many. */
export function ringNow(schedule: Schedule, now: Date): Schedule {
  let { next, again } = schedule;
  let at = schedule.ring?.at ?? new Date(0);
  let times = schedule.ring?.times ?? 0;
  const comes = (moment: Date) => {
    if (moment > at) at = moment;
    times += 1;
  };
  if (again && again <= now) {
    comes(again);
    again = null;
  }
  while (next && next <= now) {
    comes(next);
    next =
      schedule.weekdays.length > 0
        ? firstFrom(schedule, dayOf(next, schedule), next)
        : null;
  }
  return changed(schedule, {
    ...{ next, again, ring: { id: crypto.randomUUID(), at, times, isMissed: null } },
    ...(next && { day: dayOf(next, schedule) }),
  });
}

/** The first look at it decides whether it was missed. */
export function seenAt(schedule: Schedule, now: Date): Schedule {
  const { ring } = schedule;
  if (!ring || ring.isMissed !== null) return schedule;
  const isMissed = now.getTime() - ring.at.getTime() > MISSED_MS;
  return changed(schedule, { ring: { ...ring, isMissed } });
}

/** "Done" on a repeating reminder: this time is over, and the next one still comes. */
export const doneForNow = (schedule: Schedule): Schedule =>
  changed(schedule, { ring: null });

export const tenMinutesLater = (schedule: Schedule, now: Date): Schedule =>
  changed(schedule, { ring: null, again: new Date(now.getTime() + LATER_MS) });

/** The same time on the next day. */
export function tomorrow(schedule: Schedule, now: Date): Schedule {
  const { time, timeZone, next } = schedule;
  const again = momentOf(addDays(dayOf(now, schedule), 1), time, timeZone);
  // A daily one comes then anyway.
  const isPlanned = next?.getTime() === again.getTime();
  return changed(schedule, { ring: null, again: isPlanned ? null : again });
}

export const isSameReminder = (a: Reminder, b: Reminder): boolean =>
  a.time === b.time &&
  a.timeZone === b.timeZone &&
  a.weekdays.join() === b.weekdays.join() &&
  (a.weekdays.length > 0 || a.day === b.day);

const dayOf = (moment: Date, { timeZone }: Pick<Reminder, 'timeZone'>): string =>
  wallClock(moment, timeZone)[0];

/** The first chosen weekday from this day on whose moment is later than `after`. */
function firstFrom(
  { time, timeZone, weekdays }: Pick<Reminder, 'time' | 'timeZone' | 'weekdays'>,
  day: string,
  after: Date,
): Date {
  // Long ago: no need to walk through years of days.
  const today = wallClock(after, timeZone)[0];
  for (let one = day > today ? day : today; ; one = addDays(one, 1)) {
    if (!weekdays.includes(weekdayOf(one))) continue;
    const moment = momentOf(one, time, timeZone);
    if (moment > after) return moment;
  }
}
