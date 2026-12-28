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
  /**
   * "unfinished" is a draft or plan that got too long. Nothing of it was kept.
   */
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
  change?: TaskChange;
  email?: EmailDraft;
  plan?: StudyPlan;
}
/**
 * What Node.js really did with a task. Missing if nothing was changed.
 */
export interface TaskChange {
  kind: "added" | "already-added" | "updated" | "completed" | "already-completed";
  task: ChangedTask;
}
export interface ChangedTask {
  title: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due: string | null;
  priority: "low" | "medium" | "high";
}
/**
 * A draft on a card. Nothing here can send it. The browser sends the same shape back after an edit.
 */
export interface EmailDraft {
  /**
   * An email address, or empty. Only an address that the person wrote.
   */
  to: string;
  subject: string;
  text: string;
  /**
   * Goes up with every edit. A request about an older version is refused.
   */
  version: number;
}
/**
 * A plan on a card. Its steps become tasks only when the person says so.
 */
export interface StudyPlan {
  goal: string;
  /**
   * @minItems 1
   * @maxItems 10
   */
  steps: [PlanStep, ...PlanStep[]];
  /**
   * Goes up with every edit. A request about an older version is refused.
   */
  version: number;
  /**
   * "adding" lasts for a moment: the person said yes, and the tasks are being saved.
   */
  status: "waiting" | "adding" | "added" | "declined";
  /**
   * True if the tasks of an earlier plan for the same message are still there.
   */
  wasAddedBefore: boolean;
}
/**
 * One thing to do on one day. Its ID becomes the ID of the task.
 */
export interface PlanStep {
  id: string;
  title: string;
  /**
   * A day such as "2026-12-31".
   */
  due: string;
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
