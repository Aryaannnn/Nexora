/* Generated from schemas/job-reply.schema.json. Do not edit by hand. */

/**
 * What the worker should do now.
 */
export interface JobReply {
  /**
   * "pause": another file waits to be read. "gone": the document was deleted. "lost": another job has the document now.
   */
  order: "go-on" | "pause" | "gone" | "lost";
}
