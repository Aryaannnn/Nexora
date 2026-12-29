/* Generated from schemas/chat-request.schema.json. Do not edit by hand. */

/**
 * Files that are still being read or prepared.
 */
export type UnfinishedFiles = {
  files: number;
  /**
   * Pieces that are ready.
   */
  done: number;
  /**
   * All pieces, or null while a file is still being read.
   */
  total: number | null;
} | null;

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
  documents: ChatDocuments;
}
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}
/**
 * What Nexora may read for this answer. Node.js decides it. The model never sees it.
 */
export interface ChatDocuments {
  userId: string;
  /**
   * The only file to search, or null for all of them.
   */
  documentId: string | null;
  /**
   * True if the person chose their files. Then the search does not depend on the model.
   */
  mustSearch: boolean;
  /**
   * How many files the person has.
   */
  files: number;
  unfinished: UnfinishedFiles;
}
