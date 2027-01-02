/* Generated from schemas/chat-event.schema.json. Do not edit by hand. */

/**
 * What the AI service sends to Node.js, one per line. Any number of "text", "tool" and "source", and at the end one "done" or "failed".
 */
export type ChatEvent = ChatText | ChatTool | ChatSource | ChatDone | ChatFailed;
/**
 * Files that could not be searched completely yet.
 */
export type UnfinishedFiles = {
  files: number;
  /**
   * Pieces that are ready.
   */
  done: number;
  /**
   * All pieces, or null while a file is still being read.
   */
  total: number | null;
} | null;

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
    | "set_reminder"
    | "draft_email"
    | "make_study_plan"
    | "search_documents"
    | "suggest_memory"
    | "unfinished"
    | "memory_page";
  /**
   * What the tool was given, for people to read. Empty if it needs nothing.
   */
  input: string;
  status: "running" | "done" | "failed";
  email?: ChatEmail;
  plan?: ChatPlan;
  search?: ChatSearch;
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
 * How a search in the documents went.
 */
export interface ChatSearch {
  /**
   * How many places in the files Nexora got to read.
   */
  places: number;
  /**
   * How many files the person has.
   */
  files: number;
  /**
   * Why searching by meaning did not work. Word search still did.
   */
  problem: "model-missing" | "ollama-down" | null;
  /**
   * The embedding model, for the command that downloads it.
   */
  model: string;
  unfinished: UnfinishedFiles;
}
/**
 * A place that the answer uses. It comes before the text with its number. The same number again brings a better quote.
 */
export interface ChatSource {
  type: "source";
  /**
   * The number in the answer: 1 for [1].
   */
  number: number;
  documentId: string;
  /**
   * The page of the PDF, or the part of a text file.
   */
  page: number;
  /**
   * Copied from the file by code. The model does not write it.
   */
  quote: string;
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
