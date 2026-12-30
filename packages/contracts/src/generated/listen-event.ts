/* Generated from schemas/listen-event.schema.json. Do not edit by hand. */

/**
 * What the browser gets while Nexora reads an answer aloud.
 */
export type ListenEvent = ListenSound | ListenDone | ListenFailed;

/**
 * The sound of one sentence.
 */
export interface ListenSound {
  type: "sound";
  /**
   * Base64 of 24 kHz, one channel, 16 bit, the low byte first.
   */
  sound: string;
}
/**
 * Everything was sent.
 */
export interface ListenDone {
  type: "done";
  /**
   * True if the answer was too long to read all of it.
   */
  isCut: boolean;
}
/**
 * The voice stopped.
 */
export interface ListenFailed {
  type: "failed";
  code: string;
  message: string;
}
