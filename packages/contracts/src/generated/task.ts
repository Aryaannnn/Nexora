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
}
