/* Generated from schemas/edit-message.schema.json. Do not edit by hand. */

/**
 * What the browser sends to replace one of the person's own messages. Every message after it is removed, and it is answered again.
 */
export interface EditMessage {
  content: string;
  /**
   * The browser's time zone, such as "Europe/Paris".
   */
  timeZone: string;
}
