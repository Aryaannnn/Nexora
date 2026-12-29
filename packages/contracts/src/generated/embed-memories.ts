/* Generated from schemas/embed-memories.schema.json. Do not edit by hand. */

/**
 * Asks for the embeddings of a question and of memories. Only sent if there are too many memories for one answer, and never with paused ones.
 */
export interface EmbedMemories {
  question: string;
  /**
   * @maxItems 16
   */
  texts: string[];
}
