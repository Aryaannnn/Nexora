/* Generated from schemas/heard-speech.schema.json. Do not edit by hand. */

/**
 * What the AI service heard in one recording. With a problem, the text is empty.
 */
export interface HeardSpeech {
  text: string;
  language: "en" | "hi";
  problem: "silence" | "damaged" | "too-long" | "model-missing" | "too-hard" | null;
}
