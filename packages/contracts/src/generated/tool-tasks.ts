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
    | "too-many";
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
}
