/* Generated from schemas/tool-complete-task.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js when Nexora completes a task.
 */
export interface ToolCompleteTask {
  /**
   * The number of the tool in this answer, so that Node.js can complete its card.
   */
  toolId: number;
  /**
   * The title, or a part of it.
   */
  title: string;
  /**
   * A day such as "2026-12-31", or null if the person did not say. It has no time and no time zone.
   */
  due: string | null;
}
