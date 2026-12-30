/* Generated from schemas/send-message.schema.json. Do not edit by hand. */

/**
 * What the browser sends to ask something.
 */
export interface SendMessage {
  /**
   * Chosen by the browser. Sending the same ID again retries that message instead of saving it twice.
   */
  id: string;
  content: string;
  /**
   * The browser's time zone, such as "Europe/Paris".
   */
  timeZone: string;
  /**
   * "auto": Nexora decides whether to search. "all": it always searches all files. An ID: it always searches this file. Missing means "auto".
   */
  documents?: string;
  /**
   * True in voice mode. The answer is then short. It gives the message no other rights.
   */
  isSpoken?: boolean;
}
