/* Generated from schemas/answer-event.schema.json. Do not edit by hand. */

/**
 * What the browser receives while an answer is being written. First "started", then any number of "text", "tool" and "source", and at the end one "done" or "failed". A question that was answered before gets only "done".
 */
export type AnswerEvent = AnswerStarted | AnswerText | AnswerTool | AnswerSource | AnswerDone | AnswerFailed;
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
   * "unfinished" is a draft or plan that got too long. Nothing of it was kept. "memory_page" is a link that our code shows when the person wants something forgotten.
   */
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
  change?: TaskChange;
  email?: EmailDraft;
  plan?: StudyPlan;
  search?: ToolSearch;
  memory?: MemoryCard;
}
/**
 * What Node.js really did with a task. Missing if nothing was changed.
 */
export interface TaskChange {
  kind:
    | "added"
    | "already-added"
    | "updated"
    | "completed"
    | "already-completed"
    | "reminder-set"
    | "reminder-changed"
    | "reminder-already-set";
  task: ChangedTask;
}
export interface ChangedTask {
  title: string;
  /**
   * A day such as "2026-12-31", or null for no date. It has no time and no time zone.
   */
  due: string | null;
  priority: "low" | "medium" | "high";
  reminder?: Reminder;
}
/**
 * When a task reminds the person. Our code works it out, never the model.
 */
export interface Reminder {
  /**
   * The day of the next one, where the person is.
   */
  day: string;
  /**
   * On the clock where the person is, such as "09:00". Summer time does not move it.
   */
  time: string;
  /**
   * The time zone in which it was set, such as "Asia/Kolkata".
   */
  timeZone: string;
  /**
   * When it repeats: 1 is Monday and 7 is Sunday. Empty means once, and all seven means daily.
   *
   * @maxItems 7
   */
  weekdays: number[];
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
 * How a search in the documents went.
 */
export interface ToolSearch {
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
 * A memory that Nexora suggests. Only the person can save it, with a button.
 */
export interface MemoryCard {
  /**
   * "deleted" means that it was saved and later deleted. "refused" means that it could not even be offered, and "problem" says why.
   */
  status: "waiting" | "saved" | "declined" | "deleted" | "refused";
  /**
   * Only while it is waiting. After that it is empty: the text belongs to the memory, and goes with it.
   */
  text: string;
  type: "about-me" | "preference" | "goal" | "project";
  /**
   * While it is waiting: the ID that the memory will get, so that a double click saves it once. After that: the saved memory.
   */
  memoryId: string | null;
  /**
   * "known" means that this is saved already.
   */
  problem: "secret" | "known" | "off" | "full" | "too-long" | null;
}
/**
 * A place that the answer uses. It comes before the text with its number. The same number again brings a better quote.
 */
export interface AnswerSource {
  type: "source";
  source: Source;
}
/**
 * A place in a file that an answer uses. Code makes it, never the model.
 */
export interface Source {
  /**
   * The number in the answer: 1 for [1].
   */
  number: number;
  documentId: string;
  /**
   * The page of the PDF, or the part of a text file.
   */
  page: number;
  name: string;
  /**
   * A PDF has pages. The others have parts.
   */
  kind: "pdf" | "txt" | "md";
  /**
   * Data from the file, never HTML. Null after the file was deleted.
   */
  quote: string | null;
  isDeleted: boolean;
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
  /**
   * The places in files that this answer uses, by number.
   */
  sources: Source[];
  /**
   * Only on questions: where the person wanted to search. Missing means "auto".
   */
  documents?: string;
  receipt?: Receipt;
  /**
   * Only on answers: the memories that were given to the model. Only the IDs: the text belongs to the memory. Missing if there were none.
   */
  memories?: string[];
}
/**
 * On an answer: how it was made. On a question: the last try that gave no answer. Missing on messages from before there were receipts.
 */
export interface Receipt {
  /**
   * About this computer and the internet. "not-known" means that the record is missing, or that a connection failed.
   */
  state: "nothing-left" | "something-left" | "not-known";
  outcome: "done" | "stopped" | "failed";
  finishedAt: string;
  durationMs: number;
  /**
   * Null if the record of the AI service is missing.
   */
  model: string | null;
  modelCalls: number | null;
  tools: UsedTool[];
  /**
   * The files that the model got to read. Only the ID: the name belongs to the file.
   */
  documentIds: string[];
  sent: SentData[];
  changed: ChangedTasks[];
  /**
   * True if tasks could not change any more, because a file was read.
   */
  isLocked: boolean;
  refused: RefusedStep[];
  /**
   * How many memories were given to the model. Only the number. Missing on receipts from before memories were used.
   */
  memories?: number;
}
/**
 * A tool that ran, and how often.
 */
export interface UsedTool {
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
    | "suggest_memory";
  count: number;
}
/**
 * A kind of data that went to the internet, or tried to.
 */
export interface SentData {
  to: "open-meteo" | "ollama-cloud";
  what: "place-name" | "coordinates" | "chat";
  /**
   * "no-connection" means that the data was never sent.
   */
  result: "sent" | "no-connection";
  count: number;
}
/**
 * What really changed in the tasks.
 */
export interface ChangedTasks {
  kind: "added" | "updated" | "completed" | "reminder-set" | "reminder-changed";
  count: number;
}
/**
 * Something that our code did not allow.
 */
export interface RefusedStep {
  /**
   * A tool, or "request" for a request that the door did not let out.
   */
  what: "add_task" | "complete_task" | "set_reminder" | "weather" | "request" | "suggest_memory";
  reason: "after-reading" | "limit" | "address";
  count: number;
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
