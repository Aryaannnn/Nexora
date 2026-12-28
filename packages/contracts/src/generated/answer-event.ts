/* Generated from schemas/answer-event.schema.json. Do not edit by hand. */

/**
 * What the browser receives while an answer is being written. First "started", then any number of "text" and "tool", and at the end one "done" or "failed". A question that was answered before gets only "done".
 */
export type AnswerEvent = AnswerStarted | AnswerText | AnswerTool | AnswerDone | AnswerFailed;

/**
 * The question is saved and the AI is working on it.
 */
export interface AnswerStarted {
  type: "started";
}
/**
 * The next piece of the answer.
 */
export interface AnswerText {
  type: "text";
  text: string;
}
/**
 * A tool starts, or has ended.
 */
export interface AnswerTool {
  type: "tool";
  tool: ToolUse;
}
/**
 * A tool that Nexora used while answering. The chat shows it as a small card.
 */
export interface ToolUse {
  /**
   * Counts the tools in one answer. The same ID again means a new status.
   */
  id: number;
  name: "calculate" | "current_time" | "weather";
  /**
   * What the tool was given, for people to read. Empty if it needs nothing.
   */
  input: string;
  status: "running" | "done" | "failed";
}
/**
 * The answer is saved. This is all of it.
 */
export interface AnswerDone {
  type: "done";
  message: Message;
}
/**
 * One message in a chat, from the person or from the assistant.
 */
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /**
   * True if the answer reached its length limit before it was finished.
   */
  isCutOff: boolean;
  /**
   * True if the person stopped the answer before it was finished.
   */
  isStopped: boolean;
  /**
   * The tools that were used for this answer, in order.
   */
  tools: ToolUse[];
}
/**
 * There is no new answer. What was saved before stays: the question, or the old answer.
 */
export interface AnswerFailed {
  type: "failed";
  code: string;
  /**
   * Safe to show to the person.
   */
  message: string;
}
