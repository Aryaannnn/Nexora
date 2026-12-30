/* Generated from schemas/report-job.schema.json. Do not edit by hand. */

/**
 * What the worker tells Node.js, every few seconds and at the end.
 */
export interface ReportJob {
  /**
   * Proves that the worker still has the document.
   */
  token: string;
  /**
   * "paused": the rest comes later. "away": Ollama or its model is missing, so the file is not to blame.
   */
  state: "working" | "read" | "prepared" | "paused" | "failed" | "away";
  /**
   * True if a part of the work was saved. The tries then count from the start again.
   */
  hasProgress: boolean;
  /**
   * The embedding model that the AI service uses now.
   */
  model: string;
  /**
   * Only for "read".
   */
  result: ReadResult | null;
}
export interface ReadResult {
  /**
   * Null if the text was read and saved.
   */
  problem: "scanned" | "locked" | "damaged" | "empty" | "too-many-pages" | "too-much-text" | "too-hard" | null;
  pageCount: number;
  emptyPages: number;
}
