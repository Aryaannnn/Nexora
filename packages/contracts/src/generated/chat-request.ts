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
   * A signed pass for the tasks of this person, and for suggesting a memory, for this answer only. The model must never see it.
   */
  taskPass: string;
  documents: ChatDocuments;
  memory: ChatMemory;
}
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  /**
   * True if the person said this in voice mode. Then they hear the answer, so it should be short.
   */
  isSpoken?: boolean;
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
/**
 * What Nexora may know about the person for this answer. Node.js decides it.
 */
export interface ChatMemory {
  /**
   * Never paused ones, and none if memory is off.
   *
   * @maxItems 8
   */
  given: string[];
  /**
   * True if these are all that could be given. Then they are the same for the next question too.
   */
  isComplete: boolean;
  /**
   * True if the person wrote "Remember that". Then the card does not depend on the model.
   */
  mustSuggest: boolean;
  /**
   * True if the person wrote "Forget". Then they get a link to the Memory page.
   */
  isForgetting: boolean;
}
