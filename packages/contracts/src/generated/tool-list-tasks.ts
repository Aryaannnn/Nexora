/* Generated from schemas/tool-list-tasks.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js when Nexora reads the tasks.
 */
export interface ToolListTasks {
  which: "today" | "upcoming" | "open" | "done";
  /**
   * Today's date where the person is.
   */
  today: string;
}
