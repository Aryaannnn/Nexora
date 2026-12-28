/* Generated from schemas/read-document.schema.json. Do not edit by hand. */

/**
 * What Node.js sends to the AI service to have one stored file read.
 */
export interface ReadDocument {
  documentId: string;
  /**
   * The owner. The text is saved under this ID.
   */
  userId: string;
  /**
   * What the file really is. Node.js has looked inside.
   */
  kind: "pdf" | "txt" | "md";
}
