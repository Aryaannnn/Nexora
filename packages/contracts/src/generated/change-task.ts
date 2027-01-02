/* Generated from schemas/change-task.schema.json. Do not edit by hand. */

/**
 * What the browser sends to change a task. What is missing stays as it is.
 */
export interface ChangeTask {
  title?: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due?: string | null;
  priority?: "low" | "medium" | "high";
  isDone?: boolean;
  /**
   * Null takes the reminder away.
   */
  reminder?: Reminder | null;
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
