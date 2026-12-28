/* Generated from schemas/chat-event.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js, one per line. Any number of "text", and at the end one "done" or "failed".
 */
export type ChatEvent = ChatText | ChatDone | ChatFailed;

/**
 * The next piece of the answer.
 */
export interface ChatText {
  type: "text";
  text: string;
}
/**
 * The model has finished.
 */
export interface ChatDone {
  type: "done";
  /**
   * True if the answer reached its length limit before it was finished.
   */
  isCutOff: boolean;
}
/**
 * The model could not finish.
 */
export interface ChatFailed {
  type: "failed";
  reason: "unavailable" | "too-slow" | "broken";
}
