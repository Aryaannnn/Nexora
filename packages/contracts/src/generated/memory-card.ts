/* Generated from schemas/memory-card.schema.json. Do not edit by hand. */

/**
 * A memory that Nexora suggests. Only the person can save it, with a button.
 */
export interface MemoryCard {
  /**
   * "deleted" means that it was saved and later deleted. "refused" means that it could not even be offered, and "problem" says why.
   */
  status: "waiting" | "saved" | "declined" | "deleted" | "refused";
  /**
   * Only while it is waiting. After that it is empty: the text belongs to the memory, and goes with it.
   */
  text: string;
  type: "about-me" | "preference" | "goal" | "project";
  /**
   * While it is waiting: the ID that the memory will get, so that a double click saves it once. After that: the saved memory.
   */
  memoryId: string | null;
  /**
   * "known" means that this is saved already.
   */
  problem: "secret" | "known" | "off" | "full" | "too-long" | null;
}
