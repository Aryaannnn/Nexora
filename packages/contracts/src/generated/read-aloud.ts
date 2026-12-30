/* Generated from schemas/read-aloud.schema.json. Do not edit by hand. */

/**
 * What the AI service should say. Node.js took it from an answer and left out what nobody can say.
 */
export interface ReadAloud {
  /**
   * @minItems 1
   * @maxItems 1000
   */
  sentences: [SpokenSentence, ...SpokenSentence[]];
}
/**
 * One sentence, or a part of a long one.
 */
export interface SpokenSentence {
  text: string;
  language: "en" | "hi";
}
