/* Generated from schemas/voice-event.schema.json. Do not edit by hand. */

/**
 * What the AI service sends while it reads an answer aloud, one per line.
 */
export type VoiceEvent = VoiceSound | VoiceDone | VoiceFailed;

/**
 * The sound of one sentence.
 */
export interface VoiceSound {
  type: "sound";
  /**
   * Base64 of 24 kHz, one channel, 16 bit, the low byte first.
   */
  sound: string;
}
/**
 * Everything was said.
 */
export interface VoiceDone {
  type: "done";
}
/**
 * The voice stopped.
 */
export interface VoiceFailed {
  type: "failed";
  reason: "model-missing" | "too-hard" | "busy";
}
