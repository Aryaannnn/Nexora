/* Generated from schemas/reminder.schema.json. Do not edit by hand. */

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
