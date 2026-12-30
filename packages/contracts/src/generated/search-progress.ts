/* Generated from schemas/search-progress.schema.json. Do not edit by hand. */

/**
 * The files that are not yet fully prepared for searching.
 */
export interface SearchProgress {
  /**
   * Why searching by meaning does not work now. Word search still does.
   */
  problem: "model-missing" | "ollama-down" | null;
  /**
   * The embedding model, for the command that downloads it.
   */
  model: string;
  /**
   * Chat goes first, so the work waits while an answer is written.
   */
  isPaused: boolean;
  /**
   * False if Redis or the worker is off. New files then wait.
   */
  isQueueWorking: boolean;
  documents: PreparingDocument[];
}
export interface PreparingDocument {
  documentId: string;
  done: number;
  /**
   * Null until the text has been cut into pieces.
   */
  total: number | null;
  /**
   * Only word search works for this file.
   */
  hasFailed: boolean;
}
