/* Generated from schemas/email-draft.schema.json. Do not edit by hand. */

/**
 * A draft on a card. Nothing here can send it. The browser sends the same shape back after an edit.
 */
export interface EmailDraft {
  /**
   * An email address, or empty. Only an address that the person wrote.
   */
  to: string;
  subject: string;
  text: string;
  /**
   * Goes up with every edit. A request about an older version is refused.
   */
  version: number;
}
