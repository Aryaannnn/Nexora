/* Generated from schemas/task.schema.json. Do not edit by hand. */

/**
 * Something the person wants to do.
 */
export interface Task {
  id: string;
  title: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due: string | null;
  priority: "low" | "medium" | "high";
  isDone: boolean;
  reminder?: Reminder;
  /**
   * When the next reminder comes. Missing if none comes any more.
   */
  remindsAt?: string;
}
/**
 * When a task reminds the person. Our code works it out, never the model.
 */
export interface Reminder {
  /**
   * The day of the next one, where the person is.
   */
  day: string;
  /**
   * On the clock where the person is, such as "09:00". Summer time does not move it.
   */
  time: string;
  /**
   * The time zone in which it was set, such as "Asia/Kolkata".
   */
  timeZone: string;
  /**
   * When it repeats: 1 is Monday and 7 is Sunday. Empty means once, and all seven means daily.
   *
   * @maxItems 7
   */
  weekdays: number[];
}
