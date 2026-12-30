/**
 * How loud the voice is now, 0 to 1: the person's or Nexora's. The wave and the orb look
 * at it for each picture, so it is not in a store, which would draw the whole page again.
 * It is only a number: the sound cannot be made from it again.
 */
let read = () => 0;
export const voiceLevel = () => read();
export const setVoiceLevel = (next: number) => {
  read = () => next;
};
/** For a voice that can be asked at any moment. */
export const setVoiceSource = (source: () => number) => {
  read = source;
};

/** Ears do not hear in steps of the same size, so quiet speech must be visible too. */
export function levelOf(piece: Float32Array): number {
  const power = piece.reduce((sum, one) => sum + one * one, 0) / (piece.length || 1);
  const decibel = 10 * Math.log10(power + 1e-9);
  return Math.max(0, Math.min(1, (decibel + 60) / 50));
}
