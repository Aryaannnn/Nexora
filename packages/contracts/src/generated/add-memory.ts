/* Generated from schemas/add-memory.schema.json. Do not edit by hand. */

/**
 * What the browser sends to add a memory.
 */
export interface AddMemory {
  text: string;
  type: "about-me" | "preference" | "goal" | "project";
}
