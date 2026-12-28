/* Generated from schemas/read-result.schema.json. Do not edit by hand. */

/**
 * How reading a file went. The text itself stays with the AI service.
 */
export interface ReadResult {
  /**
   * Null if the text was read and saved.
   */
  problem: "scanned" | "locked" | "damaged" | "empty" | "too-many-pages" | "too-much-text" | "too-hard" | null;
  pageCount: number;
  emptyPages: number;
}
