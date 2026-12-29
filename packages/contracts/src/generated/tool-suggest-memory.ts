/* Generated from schemas/tool-suggest-memory.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js when Nexora suggests a memory. The user is in the signed pass, never here. Nothing is saved.
 */
export interface ToolSuggestMemory {
  /**
   * The number of the tool in this answer, so that Node.js can complete its card.
   */
  toolId: number;
  /**
   * Only used to find the place in the message. The card shows the words of the person.
   */
  text: string;
  type: "about-me" | "preference" | "goal" | "project";
}
