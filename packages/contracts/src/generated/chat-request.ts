/* Generated from schemas/chat-request.schema.json. Do not edit by hand. */

/**
 * What Node.js sends to the AI service: a chat, oldest message first.
 */
export interface ChatRequest {
  /**
   * @minItems 1
   */
  messages: [ChatTurn, ...ChatTurn[]];
  /**
   * The time zone of the person who is asking. Dates and times are given in it.
   */
  timeZone: string;
  /**
   * A signed pass for the tasks of this person, for this answer only. The model must never see it.
   */
  taskPass: string;
}
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
