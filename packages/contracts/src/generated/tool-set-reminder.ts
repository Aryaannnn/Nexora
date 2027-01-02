/* Generated from schemas/tool-set-reminder.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js when Nexora sets a reminder. The user is in the signed pass, never here.
 */
export interface ToolSetReminder {
  /**
   * The number of the tool in this answer, so that Node.js can complete its card.
   */
  toolId: number;
  title: string;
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
