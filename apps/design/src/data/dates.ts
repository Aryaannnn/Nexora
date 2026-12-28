const pad = (value: number) => String(value).padStart(2, '0');

/** A day as YYYY-MM-DD on this computer's calendar. toISOString would use UTC. */
export const toDay = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function dayFromNow(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDay(date);
}

/** Noon avoids surprises on days when the clocks change. */
export const fromDay = (day: string): Date => new Date(`${day}T12:00:00`);

export function describeDay(day: string): string {
  if (day === dayFromNow(0)) return 'Today';
  if (day === dayFromNow(1)) return 'Tomorrow';
  if (day === dayFromNow(-1)) return 'Yesterday';
  return fromDay(day).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function greeting(hour = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return 'Good morning.';
  if (hour >= 12 && hour < 17) return 'Good afternoon.';
  return 'Good evening.';
}
