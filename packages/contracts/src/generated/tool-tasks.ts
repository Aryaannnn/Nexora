/* Generated from schemas/tool-tasks.schema.json. Do not edit by hand. */

/**
 * What Node.js answers to a task tool.
 */
export interface ToolTasks {
  /**
   * "unclear" means that several tasks match, so nothing was changed.
   */
  outcome:
    | "listed"
    | "added"
    | "already-added"
    | "updated"
    | "completed"
    | "already-completed"
    | "unclear"
    | "not-found"
    | "too-many"
    | "reminder-set"
    | "reminder-changed"
    | "reminder-already-set"
    | "past";
  /**
   * How many tasks there are. The list may be shorter.
   */
  total: number;
  tasks: ToolTask[];
}
export interface ToolTask {
  title: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due: string | null;
  priority: "low" | "medium" | "high";
  isDone: boolean;
  reminder?: ToolReminder;
}
/**
 * Missing if the task has none.
 */
export interface ToolReminder {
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
