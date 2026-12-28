/* Generated from schemas/chat-event.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js, one per line. Any number of "text" and "tool", and at the end one "done" or "failed".
 */
export type ChatEvent = ChatText | ChatTool | ChatDone | ChatFailed;

/**
 * The next piece of the answer.
 */
export interface ChatText {
  type: "text";
  text: string;
}
/**
 * A tool starts, or has ended.
 */
export interface ChatTool {
  type: "tool";
  /**
   * Counts the tools in one answer. The same ID again means a new status.
   */
  id: number;
  name:
    | "calculate"
    | "current_time"
    | "weather"
    | "list_tasks"
    | "add_task"
    | "complete_task"
    | "draft_email"
    | "make_study_plan"
    | "unfinished";
  /**
   * What the tool was given, for people to read. Empty if it needs nothing.
   */
  input: string;
  status: "running" | "done" | "failed";
  email?: ChatEmail;
  plan?: ChatPlan;
}
/**
 * A finished email draft.
 */
export interface ChatEmail {
  to: string;
  subject: string;
  text: string;
}
/**
 * A finished study plan.
 */
export interface ChatPlan {
  goal: string;
  /**
   * @minItems 1
   * @maxItems 10
   */
  steps: [ChatStep, ...ChatStep[]];
}
/**
 * One step of the plan.
 */
export interface ChatStep {
  title: string;
  /**
   * A day such as "2026-12-31".
   */
  due: string;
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
