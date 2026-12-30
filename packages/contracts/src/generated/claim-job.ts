/* Generated from schemas/claim-job.schema.json. Do not edit by hand. */

/**
 * What the worker sends to Node.js when it takes a job from the queue.
 */
export interface ClaimJob {
  /**
   * The embedding model that the AI service uses now.
   */
  model: string;
}
