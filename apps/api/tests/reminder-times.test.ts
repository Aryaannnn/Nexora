import type { Reminder } from '@assistant/contracts';
import { describe, expect, it } from 'vitest';
import {
  doneForNow,
  ringNow,
  seenAt,
  startReminder,
  tenMinutesLater,
  tomorrow,
} from '../src/modules/reminders/schedule.js';
import { addDays, momentOf, wallClock, weekdayOf } from '../src/shared/zoned-time.js';

const at = (text: string) => new Date(text);
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
const berlin = 'Europe/Berlin';
const set = (reminder: Partial<Reminder>, now: string) =>
  startReminder(
    { day: '2026-12-31', time: '09:00', timeZone: 'UTC', weekdays: [], ...reminder },
    at(now),
  );
const start = (reminder: Partial<Reminder>, now: string) => set(reminder, now)!;

describe('the clock on the wall', () => {
  it.each([
    ['Asia/Kolkata', '2026-12-31T03:30:00.000Z'],
    ['America/New_York', '2026-12-31T14:00:00.000Z'],
    ['Pacific/Kiritimati', '2026-12-30T19:00:00.000Z'], // Already the next day there.
    ['Asia/Kathmandu', '2026-12-31T03:15:00.000Z'],
    ['UTC', '2026-12-31T09:00:00.000Z'],
  ])('finds the moment in %s and back', (zone, moment) => {
    expect(momentOf('2026-12-31', '09:00', zone).toISOString()).toBe(moment);
    expect(wallClock(at(moment), zone)).toEqual(['2026-12-31', '09:00']);
  });

  it('uses the first minute after a time that summer time leaves out', () => {
    // At 2:00 the clock jumps to 3:00. In Lord Howe it jumps by half an hour.
    const spring = momentOf('2027-03-28', '02:30', berlin);
    expect(spring.toISOString()).toBe('2027-03-28T01:00:00.000Z');
    expect(wallClock(spring, berlin)).toEqual(['2027-03-28', '03:00']);
    const island = momentOf('2027-10-03', '02:15', 'Australia/Lord_Howe');
    expect(wallClock(island, 'Australia/Lord_Howe')).toEqual(['2027-10-03', '02:30']);
    // Here midnight itself is missing.
    const cairo = momentOf('2027-04-30', '00:00', 'Africa/Cairo');
    expect(wallClock(cairo, 'Africa/Cairo')).toEqual(['2027-04-30', '01:00']);
  });

  it('uses the first of two equal times, unless that one is over', () => {
    const first = '2027-10-31T00:30:00.000Z';
    const second = '2027-10-31T01:30:00.000Z';
    const autumn = (notBefore?: Date) =>
      momentOf('2027-10-31', '02:30', berlin, notBefore).toISOString();
    expect(autumn()).toBe(first);
    expect(autumn(at('2027-10-31T00:45:00Z'))).toBe(second);
  });

  it('counts days over the end of a month and a year', () => {
    expect([addDays('2026-12-31', 1), addDays('2028-02-28', 1)]).toEqual([
      ...['2027-01-01', '2028-02-29'],
    ]);
    expect([weekdayOf('2026-12-28'), weekdayOf('2027-01-03')]).toEqual([1, 7]);
  });
});

describe('a reminder', () => {
  it('refuses what is over or years away', () => {
    expect(set({}, '2026-12-31T09:00:00.001Z')).toBeUndefined();
    expect(set({}, '2026-12-31T09:00:00Z')).toBeDefined();
    expect(set({ day: '2040-01-01' }, '2026-12-31T00:00:00Z')).toBeUndefined();
  });

  it('comes once, and then never again', () => {
    const rung = ringNow(start({}, '2026-12-30T00:00:00Z'), at('2026-12-31T09:00:03Z'));
    expect(rung).toMatchObject({ next: null, wakeAt: null });
    expect(rung.ring).toMatchObject({ at: at('2026-12-31T09:00:00Z'), times: 1 });
  });

  it('keeps 9 o’clock in the morning when summer time begins and ends', () => {
    for (const [day, before, after] of [
      ['2027-03-27', '2027-03-27T08:00:00.000Z', '2027-03-28T07:00:00.000Z'],
      ['2027-10-30', '2027-10-30T07:00:00.000Z', '2027-10-31T08:00:00.000Z'],
    ] as const) {
      const daily = start(
        { day, timeZone: berlin, weekdays: EVERY_DAY },
        `${day}T00:00Z`,
      );
      expect(daily.next?.toISOString()).toBe(before);
      const rung = ringNow(daily, at(before));
      expect(rung.next?.toISOString()).toBe(after);
    }
  });

  it('does not lose its time after a night in which it did not exist', () => {
    const night = { day: '2027-03-27', time: '02:30', timeZone: berlin };
    let daily = start({ ...night, weekdays: EVERY_DAY }, '2027-03-26T12:00:00Z');
    const shown: string[] = [];
    for (let one = 0; one < 3; one += 1) {
      shown.push(wallClock(daily.next!, berlin).join(' '));
      daily = ringNow(daily, daily.next!);
    }
    expect(shown).toEqual(['2027-03-27 02:30', '2027-03-28 03:00', '2027-03-29 02:30']);
  });

  it('comes once in the night that has the hour twice', () => {
    const night = { day: '2027-10-31', time: '02:30', timeZone: berlin };
    const daily = start({ ...night, weekdays: EVERY_DAY }, '2027-10-30T12:00:00Z');
    const rung = ringNow(daily, daily.next!);
    expect(rung.next?.toISOString()).toBe('2027-11-01T01:30:00.000Z');
  });

  it('comes on the chosen weekdays, also over midnight and the new year', () => {
    // Thursday 31 December. In India it is already Friday.
    const india = { time: '00:00', timeZone: 'Asia/Kolkata', weekdays: [5, 1] };
    let some = start({ ...india, day: '2026-12-31' }, '2026-12-31T12:00:00Z');
    expect(some.day).toBe('2027-01-01');
    const days: string[] = [];
    for (let one = 0; one < 4; one += 1) {
      days.push(some.day);
      some = ringNow(some, some.next!);
    }
    expect(days).toEqual(['2027-01-01', '2027-01-04', '2027-01-08', '2027-01-11']);
  });

  it('begins on the first day that fits', () => {
    const weekly = start({ weekdays: [3] }, '2026-12-01T00:00:00Z'); // A Thursday.
    expect(weekly.day).toBe('2027-01-06');
    // Today, but this time is over.
    const daily = start({ weekdays: EVERY_DAY }, '2026-12-31T10:00:00Z');
    expect(daily.day).toBe('2027-01-01');
  });

  it('becomes one reminder if the computer was off for days', () => {
    const daily = start({ weekdays: EVERY_DAY }, '2026-12-31T00:00:00Z');
    const now = at('2027-01-04T12:00:00Z');
    const rung = seenAt(ringNow(daily, now), now);
    expect(rung.ring).toMatchObject({
      ...{ at: at('2027-01-04T09:00:00Z'), times: 5, isMissed: true },
    });
    expect(rung.next).toEqual(at('2027-01-05T09:00:00Z'));
  });

  it('is missed only if nobody could see it in time, and stays so', () => {
    const rung = ringNow(start({}, '2026-12-30T00:00:00Z'), at('2026-12-31T09:00:10Z'));
    const quick = seenAt(rung, at('2026-12-31T09:00:20Z'));
    expect(quick.ring?.isMissed).toBe(false);
    expect(seenAt(quick, at('2026-12-31T20:00:00Z'))).toBe(quick);
    expect(seenAt(rung, at('2026-12-31T20:00:00Z')).ring?.isMissed).toBe(true);
  });

  it('comes again 10 minutes later, or tomorrow at its own time', () => {
    const now = at('2026-12-31T09:04:00Z');
    const rung = ringNow(start({}, '2026-12-30T00:00:00Z'), now);
    const later = tenMinutesLater(rung, now);
    expect(later).toMatchObject({ ring: null, wakeAt: at('2026-12-31T09:14:00Z') });
    // Not at 9:14: the next day goes back to the time that was set.
    const again = ringNow(later, at('2026-12-31T09:14:00Z'));
    expect(tomorrow(again, now).wakeAt).toEqual(at('2027-01-01T09:00:00Z'));
  });

  it('goes on repeating after every button', () => {
    const daily = start({ weekdays: EVERY_DAY }, '2026-12-31T00:00:00Z');
    const now = at('2026-12-31T09:00:00Z');
    const rung = ringNow(daily, now);
    const next = at('2027-01-01T09:00:00Z');
    expect(doneForNow(rung)).toMatchObject({ ring: null, wakeAt: next });
    expect(tenMinutesLater(rung, now)).toMatchObject({ next, ring: null });
    // Tomorrow it comes anyway, and only once.
    expect(ringNow(tomorrow(rung, now), next).ring?.times).toBe(1);
  });
});
