/** Silence of this length means that the person has finished. */
export const SILENCE_SECONDS = 1.2;
// A click or a cough is shorter than a word.
const WORD_SECONDS = 0.2;
const GAP_SECONDS = 0.4;
// Levels go from 0 to 1, and 0.02 is one decibel. See levelOf.
const ABOVE_THE_ROOM = 0.16;
const QUIETEST_SPEECH = 0.25;
const LOUDEST_ROOM = 0.7;

export type Hearing = 'waiting' | 'speaking' | 'over';

/**
 * Notices when somebody begins and stops speaking, from the loudness alone. It learns how
 * loud the room is: between two words even a fast speaker is quiet, but a fan never is.
 */
export function createEar() {
  let room = 0.35;

  /** Begins a new turn. What it knows about the room stays. */
  return function listen() {
    let last = 0;
    let loud = 0;
    let quiet = 0;
    let hasSpoken = false;

    return (seconds: number, level: number): Hearing => {
      const passed = Math.max(0, seconds - last);
      last = seconds;
      const isLoud = level > Math.max(room + ABOVE_THE_ROOM, QUIETEST_SPEECH);
      room =
        level < room
          ? room + (level - room) * Math.min(1, passed * 5)
          : Math.min(level, LOUDEST_ROOM, room + passed * 0.05);

      if (isLoud) {
        loud += passed;
        quiet = 0;
      } else {
        quiet += passed;
        if (quiet > GAP_SECONDS && !hasSpoken) loud = 0;
      }
      if (loud >= WORD_SECONDS) hasSpoken = true;
      if (!hasSpoken) return 'waiting';
      return quiet >= SILENCE_SECONDS ? 'over' : 'speaking';
    };
  };
}
