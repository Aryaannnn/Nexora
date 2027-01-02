/**
 * Turns the clock on someone's wall into a moment, and back. Summer time makes this less
 * simple than it looks: one night a year an hour is missing, and one night it comes twice.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const clocks = new Map<string, Intl.DateTimeFormat>();

function clockIn(timeZone: string): Intl.DateTimeFormat {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat('en', {
      ...{ timeZone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23' },
      ...{ year: 'numeric', month: '2-digit', day: '2-digit' },
      ...{ hour: '2-digit', minute: '2-digit' },
    });
    clocks.set(timeZone, clock);
  }
  return clock;
}

/** What calendar and clock show there, such as ["2026-12-31", "09:00"]. */
export function wallClock(moment: Date, timeZone: string): [day: string, time: string] {
  const parts = clockIn(timeZone).formatToParts(moment);
  const part = (type: string) => parts.find((one) => one.type === type)?.value ?? '';
  return [
    `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`,
    `${part('hour')}:${part('minute')}`,
  ];
}

/**
 * The moment when the clock there shows this. If the clock jumps over that time, it is
 * the moment right after the jump. If the clock shows it twice, it is the first one that
 * is not before `notBefore`.
 */
export function momentOf(
  day: string,
  time: string,
  timeZone: string,
  notBefore = new Date(0),
): Date {
  const wanted = `${day} ${time}`;
  const shown = (ms: number) => wallClock(new Date(ms), timeZone).join(' ');
  const asUtc = Date.parse(`${day}T${time}:00Z`);
  const offsetAt = (ms: number) => {
    const [thatDay, thatTime] = wallClock(new Date(ms), timeZone);
    return Date.parse(`${thatDay}T${thatTime}:00Z`) - Math.floor(ms / 60_000) * 60_000;
  };
  // The clock can only have changed in between these two.
  const offsets = [offsetAt(asUtc - DAY_MS), offsetAt(asUtc + DAY_MS)];
  const moments = offsets.map((offset) => asUtc - offset).sort((a, b) => a - b);
  const real = moments.filter((ms) => shown(ms) === wanted);
  const first = real.find((ms) => ms >= notBefore.getTime()) ?? real.at(-1);
  if (first !== undefined) return new Date(first);

  // This time does not exist on that day. Find the minute of the jump.
  let [before = 0, after = 0] = moments;
  while (after - before > 60_000) {
    const middle = Math.floor((before + after) / 120_000) * 60_000;
    if (shown(middle) >= wanted) after = middle;
    else before = middle;
  }
  return new Date(shown(before) >= wanted ? before : after);
}

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00Z`) + count * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** 1 is Monday and 7 is Sunday. */
export const weekdayOf = (day: string): number =>
  new Date(`${day}T00:00Z`).getUTCDay() || 7;
