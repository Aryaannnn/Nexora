/* Generated from schemas/chat-reply.schema.json. Do not edit by hand. */

/**
 * What the AI service answers.
 */
export interface ChatReply {
  content: string;
  /**
   * True if the answer reached its length limit before it was finished.
   */
  isCutOff: boolean;
}
