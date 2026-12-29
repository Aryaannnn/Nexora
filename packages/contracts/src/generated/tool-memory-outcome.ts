/* Generated from schemas/tool-memory-outcome.schema.json. Do not edit by hand. */

/**
 * What Node.js answers when Nexora suggests a memory.
 */
export interface ToolMemoryOutcome {
  /**
   * "shown" means that the person sees a card with buttons. "locked" means that a file was read.
   */
  outcome:
    "shown" | "not-their-words" | "declined" | "one-only" | "locked" | "secret" | "known" | "off" | "full" | "too-long";
}
