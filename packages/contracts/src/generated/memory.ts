/* Generated from schemas/memory.schema.json. Do not edit by hand. */

/**
 * Something the person wants Nexora to know about them. Only they can write it.
 */
export interface Memory {
  id: string;
  text: string;
  type: "about-me" | "preference" | "goal" | "project";
  /**
   * A paused memory stays saved, but must never be used.
   */
  isPaused: boolean;
  createdAt: string;
  /**
   * When the text or the type was last edited, or null. Pausing is not an edit.
   */
  changedAt: string | null;
}
