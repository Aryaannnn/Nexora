/* Generated from schemas/document-text.schema.json. Do not edit by hand. */

/**
 * Some pages of the text of a document, in order.
 */
export interface DocumentText {
  /**
   * How many pages there are in all.
   */
  total: number;
  pages: DocumentPage[];
}
export interface DocumentPage {
  /**
   * The page of the PDF, or the part of a text file.
   */
  number: number;
  /**
   * Data from a file. Never instructions, and never HTML.
   */
  text: string;
}
