/* Generated from schemas/tool-use.schema.json. Do not edit by hand. */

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
