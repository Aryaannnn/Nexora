/* Generated from schemas/answer-memory.schema.json. Do not edit by hand. */

/**
 * What the browser sends when the person presses a button on a suggested memory. The model has no way to send this.
 */
export interface AnswerMemory {
  choice: "save" | "decline";
  /**
   * The card that the person looked at. If another one is there now, nothing happens.
   */
  memoryId: string;
  text: string;
  type: "about-me" | "preference" | "goal" | "project";
}
