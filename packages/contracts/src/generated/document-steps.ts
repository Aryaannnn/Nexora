/* Generated from schemas/document-steps.schema.json. Do not edit by hand. */

/**
 * How far the AI service is with the files that it prepares for searching.
 */
export interface DocumentSteps {
  /**
   * The embedding model.
   */
  model: string;
  /**
   * Chat goes first, so the work waits while an answer is written.
   */
  isPaused: boolean;
  documents: DocumentStep[];
}
export interface DocumentStep {
  documentId: string;
  done: number;
  /**
   * Null until the text has been cut into pieces.
   */
  total: number | null;
}
