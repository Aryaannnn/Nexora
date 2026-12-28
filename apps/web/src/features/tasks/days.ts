import type { Task } from '@assistant/contracts';
import { useSyncExternalStore } from 'react';

/** A day such as "2026-12-31", on this computer's calendar. */
export function toDay(moment: Date): string {
  const [year, month, day] = [
    moment.getFullYear(),
    moment.getMonth() + 1,
    moment.getDate(),
  ];
  return [
    String(year).padStart(4, '0'),
    String(month).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}

/** Today's date. A page that stays open over midnight changes by itself. */
export function useToday(): string {
  return useSyncExternalStore(checkOften, () => toDay(new Date()));
}

function checkOften(onChange: () => void): () => void {
  const timer = setInterval(onChange, 15_000);
  return () => clearInterval(timer);
}

/**
 * Midnight on this computer. `new Date('2026-12-31')` would mean midnight in London,
 * which is still 30 December in America.
 */
function fromDay(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

/** "Thu, 31 Dec 2026", in the words of this browser. */
export const writeDay = (day: string): string =>
  fromDay(day).toLocaleDateString(undefined, {
    ...{ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  });

/** "Today", "Tomorrow", "Yesterday" or the date. */
export function describeDue(due: string, today: string): string {
  const near = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' };
  for (const [days, word] of Object.entries(near)) {
    const day = fromDay(today);
    day.setDate(day.getDate() + Number(days));
    if (toDay(day) === due) return word;
  }
  return writeDay(due);
}

export type Filter = 'today' | 'upcoming' | 'done';

/** Where the Tasks page shows a task. Late tasks still need doing today. */
export function filterFor({ due, isDone }: Pick<Task, 'due' | 'isDone'>, today: string) {
  if (isDone) return 'done';
  return due !== null && due <= today ? 'today' : 'upcoming';
}
