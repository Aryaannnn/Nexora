/* Generated from schemas/order-jobs.schema.json. Do not edit by hand. */

/**
 * What Node.js sends to the AI service to put work into the queue. Only IDs go in.
 */
export interface OrderJobs {
  /**
   * @maxItems 500
   */
  jobs: OrderedJob[];
}
export interface OrderedJob {
  documentId: string;
  /**
   * "read": get the text out of the file. "prepare": make the text searchable.
   */
  step: "read" | "prepare";
}
