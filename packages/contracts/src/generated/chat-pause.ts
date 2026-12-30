/* Generated from schemas/chat-pause.schema.json. Do not edit by hand. */

/**
 * Whether the background work may use the computer now.
 */
export interface ChatPause {
  /**
   * False if an answer was being written the whole time.
   */
  isQuiet: boolean;
}
