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
}
