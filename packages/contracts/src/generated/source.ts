/* Generated from schemas/source.schema.json. Do not edit by hand. */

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
