/* Generated from schemas/tool-use.schema.json. Do not edit by hand. */

/**
 * A tool that Nexora used while answering. The chat shows it as a small card.
 */
export interface ToolUse {
  /**
   * Counts the tools in one answer. The same ID again means a new status.
   */
  id: number;
  name: "calculate" | "current_time" | "weather" | "list_tasks" | "add_task" | "complete_task";
  /**
   * What the tool was given, for people to read. Empty if it needs nothing.
   */
  input: string;
  status: "running" | "done" | "failed";
  change?: TaskChange;
}
/**
 * What Node.js really did with a task. Missing if nothing was changed.
 */
export interface TaskChange {
  kind: "added" | "already-added" | "updated" | "completed" | "already-completed";
  task: ChangedTask;
}
export interface ChangedTask {
  title: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due: string | null;
  priority: "low" | "medium" | "high";
}
