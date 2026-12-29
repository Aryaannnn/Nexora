/* Generated from schemas/change-memory.schema.json. Do not edit by hand. */

/**
 * What the browser sends to change a memory. What is missing stays as it is.
 */
export interface ChangeMemory {
  text?: string;
  type?: "about-me" | "preference" | "goal" | "project";
  isPaused?: boolean;
}
