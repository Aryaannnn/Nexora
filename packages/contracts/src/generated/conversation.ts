/* Generated from schemas/conversation.schema.json. Do not edit by hand. */

/**
 * One chat, as shown in the sidebar.
 */
export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /**
   * True while the AI is working on an answer in this chat.
   */
  isAnswering: boolean;
}
