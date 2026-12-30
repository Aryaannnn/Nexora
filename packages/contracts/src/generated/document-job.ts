/* Generated from schemas/document-job.schema.json. Do not edit by hand. */

/**
 * What the worker has to do with one document, and for how long it may keep it.
 */
export interface DocumentJob {
  documentId: string;
  /**
   * The owner. Everything is saved under this ID.
   */
  userId: string;
  /**
   * What the file really is. Node.js has looked inside.
   */
  kind: "pdf" | "txt" | "md";
  /**
   * The name of the file. It helps the embedding model.
   */
  title: string;
  /**
   * "read": get the text out of the file. "prepare": make the text searchable.
   */
  step: "read" | "prepare";
  /**
   * Proves that the worker still has the document.
   */
  token: string;
}
