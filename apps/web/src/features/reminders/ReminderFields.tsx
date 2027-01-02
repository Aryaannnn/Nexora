import type { Reminder } from '@assistant/contracts';
import { browserTimeZone } from '../chat/time-zone';
import { WEEKDAYS, weekdayName } from './words';

type Repeat = 'never' | 'daily' | 'weekly' | 'chosen';
const REPEATS: Record<Repeat, string> = {
  never: 'Does not repeat',
  daily: 'Every day',
  weekly: 'Every week',
  chosen: 'On chosen weekdays',
};

export interface ReminderDraft {
  isOn: boolean;
  day: string;
  time: string;
  repeat: Repeat;
  /** Only for "chosen". */
  weekdays: number[];
  timeZone: string;
}

const weekdayOf = (day: string) => new Date(`${day}T00:00Z`).getUTCDay() || 7;

export function draftFrom(reminder: Reminder | undefined, today: string): ReminderDraft {
  const { day = today, time = '', weekdays = [] } = reminder ?? {};
  const isWeekly = weekdays.length === 1 && weekdays[0] === weekdayOf(day);
  const repeat =
    weekdays.length === 0
      ? 'never'
      : weekdays.length === 7
        ? 'daily'
        : isWeekly
          ? 'weekly'
          : 'chosen';
  return {
    ...{ isOn: reminder !== undefined, day, time, repeat, weekdays },
    timeZone: reminder?.timeZone ?? browserTimeZone(),
  };
}

/** Null means no reminder, and undefined that something is still missing. */
export function reminderFrom(draft: ReminderDraft): Reminder | null | undefined {
  const { isOn, day, time, repeat, timeZone } = draft;
  if (!isOn) return null;
  if (!day || !time || (repeat === 'chosen' && draft.weekdays.length === 0)) {
    return undefined;
  }
  const weekdays = {
    ...{ never: [], daily: WEEKDAYS, weekly: [weekdayOf(day)] },
    chosen: draft.weekdays.toSorted((a, b) => a - b),
  }[repeat];
  return { day, time, timeZone, weekdays };
}

/** The part of the task form that sets a reminder. */
export function ReminderFields(props: {
  draft: ReminderDraft;
  onChange: (draft: ReminderDraft) => void;
}) {
  const { draft, onChange } = props;
  const { isOn, day, time, repeat, weekdays, timeZone } = draft;
  // Whoever changes it means the clock here, not the one of an earlier journey.
  const change = (part: Partial<ReminderDraft>) =>
    onChange({ ...draft, timeZone: browserTimeZone(), ...part });

  return (
    <fieldset className="rounded-2xl border border-line p-4">
      <legend className="sr-only">Reminder</legend>
      <label className="flex min-h-6 cursor-pointer items-center gap-3 font-medium">
        <input
          type="checkbox"
          checked={isOn}
          onChange={(event) => change({ isOn: event.target.checked })}
          className="size-4.5 accent-electric"
        />
        Remind me
      </label>
      {isOn && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-4">
            <label>
              <span className="mb-1.5 block text-sm text-soft">Day</span>
              <input
                type="date"
                required
                value={day}
                onChange={(event) => change({ day: event.target.value })}
                className="field"
              />
            </label>
            <label>
              <span className="mb-1.5 block text-sm text-soft">Time</span>
              <input
                type="time"
                required
                value={time}
                onChange={(event) => change({ time: event.target.value.slice(0, 5) })}
                className="field"
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-sm text-soft">Repeat</span>
            <select
              value={repeat}
              onChange={(event) => change({ repeat: event.target.value as Repeat })}
              className="field"
            >
              {Object.entries(REPEATS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {repeat === 'chosen' && (
            <div role="group" aria-label="Weekdays" className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((weekday) => {
                const isChosen = weekdays.includes(weekday);
                return (
                  <button
                    key={weekday}
                    type="button"
                    aria-pressed={isChosen}
                    aria-label={weekdayName(weekday, 'long')}
                    onClick={() =>
                      change({
                        weekdays: isChosen
                          ? weekdays.filter((one) => one !== weekday)
                          : [...weekdays, weekday],
                      })
                    }
                    className={`min-h-9 rounded-lg border px-2.5 text-sm ${isChosen ? 'border-cyan bg-white/9 text-ink' : 'border-line text-soft hover:text-ink'}`}
                  >
                    {weekdayName(weekday)}
                  </button>
                );
              })}
            </div>
          )}
          {timeZone !== browserTimeZone() && (
            <p className="text-sm text-soft">
              This time is on the clock in {timeZone}, where you set it.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
