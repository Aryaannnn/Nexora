/* Generated from schemas/tool-add-task.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js when Nexora adds a task. The user is in the signed pass, never here.
 */
export interface ToolAddTask {
  /**
   * The number of the tool in this answer, so that Node.js can complete its card.
   */
  toolId: number;
  title: string;
  /**
   * A day such as "2026-12-31", or null if the person did not say. It has no time and no time zone.
   */
  due: string | null;
  /**
   * Null if the person did not say.
   */
  priority: "low" | "medium" | "high" | null;
}
