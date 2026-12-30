/* Generated from schemas/document.schema.json. Do not edit by hand. */

/**
 * A file that the person added. Its text is read in the background.
 */
export interface Document {
  id: string;
  /**
   * The name of the file, only to show it. It is never used as a path.
   */
  name: string;
  /**
   * What the file really is. Node.js has looked inside.
   */
  kind: "pdf" | "txt" | "md";
  /**
   * In bytes.
   */
  size: number;
  status: "waiting" | "reading" | "ready" | "failed";
  /**
   * Why reading failed. "gave-up" means that it broke off again and again.
   */
  problem:
    "scanned" | "locked" | "damaged" | "empty" | "too-many-pages" | "too-much-text" | "too-hard" | "gave-up" | null;
  /**
   * Pages of a PDF, or parts of a text file. Null until it is ready.
   */
  pageCount: number | null;
  /**
   * Pages without any text, for example scanned ones. Null until it is ready.
   */
  emptyPages: number | null;
  createdAt: string;
}
