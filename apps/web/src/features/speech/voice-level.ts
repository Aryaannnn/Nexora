/**
 * How loud the voice is now, 0 to 1. The orb looks at it for each picture, so it is not in
 * a store, which would draw the whole page again. It is only a number: the sound cannot
 * be made from it again.
 */
let level = 0;
export const voiceLevel = () => level;
export const setVoiceLevel = (next: number) => {
  level = next;
};
