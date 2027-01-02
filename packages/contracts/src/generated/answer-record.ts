/* Generated from schemas/answer-record.schema.json. Do not edit by hand. */

/**
 * What the AI service wrote down while it worked on one answer. Code writes it, never the model, and it holds no private text.
 */
export interface AnswerRecord {
  model: string;
  modelCalls: number;
  /**
   * Each tool that ran, in order.
   */
  tools: (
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
  )[];
  /**
   * The files that the model got to read. Only the ID: the name belongs to the file.
   */
  documentIds: string[];
  sent: SentData[];
  refused: RefusedStep[];
  /**
   * False if the work had not ended yet, so something may be missing.
   */
  isComplete: boolean;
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
