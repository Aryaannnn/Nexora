/* Generated from schemas/memory-embeddings.schema.json. Do not edit by hand. */

/**
 * Embeddings with the length 1, so that comparing two of them is a multiplication.
 */
export interface MemoryEmbeddings {
  model: string;
  question: number[];
  /**
   * One for each text, in the same order.
   */
  texts: number[][];
}
