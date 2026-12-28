/* Generated from schemas/add-task.schema.json. Do not edit by hand. */

/**
 * What the browser sends to add a task.
 */
export interface AddTask {
  title: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due: string | null;
  priority: "low" | "medium" | "high";
}
