/* Generated from schemas/transcript.schema.json. Do not edit by hand. */

/**
 * What somebody said, as text for the message box. Nothing is saved, and only the person can send it.
 */
export interface Transcript {
  text: string;
  language: "en" | "hi";
}
