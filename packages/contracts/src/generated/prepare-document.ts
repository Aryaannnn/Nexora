/* Generated from schemas/prepare-document.schema.json. Do not edit by hand. */

/**
 * What Node.js sends to the AI service to have the text of a file made searchable.
 */
export interface PrepareDocument {
  documentId: string;
  /**
   * The owner. The pieces are saved under this ID.
   */
  userId: string;
  /**
   * The name of the file. It helps the embedding model.
   */
  title: string;
}
