/* Generated from schemas/receipt.schema.json. Do not edit by hand. */

/**
 * What our code wrote down about one try at an answer. The model never sees it and cannot change it.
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
