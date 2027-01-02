/* Generated from schemas/due-reminders.schema.json. Do not edit by hand. */

/**
 * What the bell shows.
 */
export interface DueReminders {
  due: DueReminder[];
  /**
   * When the next one comes, so that the page can look again at that moment.
   */
  nextAt: string | null;
}
/**
 * A reminder that has come and was not answered yet.
 */
export interface DueReminder {
  /**
   * New each time that the reminder comes, so an old button cannot answer a new one.
   */
  id: string;
  title: string;
  /**
   * When it was due.
   */
  at: string;
  /**
   * How often it came since the last answer.
   */
  times: number;
  /**
   * True if Nexora was not open when it was due.
   */
  isMissed: boolean;
  isRepeating: boolean;
}
