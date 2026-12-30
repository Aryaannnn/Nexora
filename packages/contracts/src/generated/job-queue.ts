/* Generated from schemas/job-queue.schema.json. Do not edit by hand. */

/**
 * How the queue for background work is doing.
 */
export interface JobQueue {
  isRedisRunning: boolean;
  /**
   * False too if Redis is off, because then nobody can know.
   */
  isWorkerRunning: boolean;
  /**
   * Jobs that nobody has begun yet. Null if Redis is off.
   */
  waiting: number | null;
  /**
   * The embedding model that the AI service uses now.
   */
  model: string;
  /**
   * Why documents cannot be prepared now, even if the queue works.
   */
  problem: "model-missing" | "ollama-down" | null;
}
