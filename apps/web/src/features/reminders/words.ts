import type { DueReminder, Reminder } from '@assistant/contracts';
import { browserTimeZone } from '../chat/time-zone';
import { describeDue, toDay } from '../tasks/days';

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** "Mon" or "Monday", in the words of this browser. 1 is Monday. */
export const weekdayName = (weekday: number, weekdayStyle: 'short' | 'long' = 'short') =>
  // 1 January 2024 was a Monday.
  new Date(2024, 0, weekday).toLocaleDateString(undefined, { weekday: weekdayStyle });

export function describeRepeat(weekdays: number[]): string {
  if (weekdays.length === 0) return '';
  if (weekdays.length === 7) return 'every day';
  return `every ${weekdays.map((day) => weekdayName(day)).join(', ')}`;
}

function writeTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return writeClock(new Date(2024, 0, 1, hours, minutes));
}

const writeClock = (moment: Date) =>
  moment.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** "Tomorrow, 09:00, every day". Says the time zone only if it is not the one here. */
export function describeReminder(reminder: Reminder, today: string): string {
  const { day, time, timeZone, weekdays } = reminder;
  const zone = timeZone === browserTimeZone() ? '' : ` (${timeZone})`;
  const parts = [describeDue(day, today), writeTime(time) + zone];
  const repeat = describeRepeat(weekdays);
  return [...parts, ...(repeat ? [repeat] : [])].join(', ');
}

/** "Today, 09:00", on the clock of this computer. */
export function describeMoment(moment: string, today: string): string {
  const date = new Date(moment);
  return `${describeDue(toDay(date), today)}, ${writeClock(date)}`;
}

export function describeDueReminder(due: DueReminder, today: string): string {
  const { at, times, isMissed } = due;
  const count = times > 1 ? `, came ${times} times` : '';
  return `${isMissed ? 'Missed: ' : ''}${describeMoment(at, today)}${count}`;
}
