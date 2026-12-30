import { expect, it } from 'vitest';
import { createEar, type Hearing } from './end-of-speech';

const PIECE = 0.043;
type Ear = ReturnType<typeof createEar>;

/** Plays parts of [seconds, level], and gives what was noticed, and when. */
function play(ear: Ear, ...parts: [seconds: number, level: number | (() => number)][]) {
  const hear = ear();
  const changes: [Hearing, number][] = [];
  let now = 0;
  for (const [length, level] of parts) {
    for (let at = 0; at < length; at += PIECE) {
      now += PIECE;
      const hearing = hear(now, typeof level === 'number' ? level : level());
      if (changes.at(-1)?.[0] !== hearing) changes.push([hearing, now]);
      if (hearing === 'over') return changes;
    }
  }
  return changes;
}
/** Loud words with short gaps, as people speak. */
function speech(loud = 0.8, gap = 0.1) {
  let piece = 0;
  return () => ((piece += 1) % 9 < 7 ? loud : gap);
}

it('ends a turn a good second after the last word', () => {
  const changes = play(createEar(), [1, 0.1], [3, speech()], [3, 0.1]);
  expect(changes.map(([hearing]) => hearing)).toEqual(['waiting', 'speaking', 'over']);
  expect(changes[2]![1]).toBeGreaterThan(5);
  expect(changes[2]![1]).toBeLessThan(5.6);
});

it('does not end it in a short pause for thinking', () => {
  const changes = play(createEar(), [2, speech()], [0.9, 0.1], [2, speech()]);
  expect(changes.at(-1)![0]).toBe('speaking');
});

it('hears nothing in silence, in a click and in a steady fan', () => {
  for (const parts of [
    [[30, 0.05]],
    [
      [2, 0.05],
      [0.1, 0.9],
      [5, 0.05],
    ],
    [[30, 0.45]],
  ] as [number, number][][]) {
    expect(play(createEar(), ...parts).map(([hearing]) => hearing)).toEqual(['waiting']);
  }
});

it('learns a loud room, and still hears speech in it', () => {
  const ear = createEar();
  // At first the noise looks like speech. That turn ends by itself.
  expect(play(ear, [20, 0.6]).at(-1)![0]).toBe('over');
  expect(play(ear, [10, 0.6])).toHaveLength(1);
  const changes = play(ear, [1, 0.6], [3, speech(0.92, 0.6)], [3, 0.6]);
  expect(changes.map(([hearing]) => hearing)).toEqual(['waiting', 'speaking', 'over']);
});

it('hears somebody who speaks quietly in a quiet room', () => {
  expect(play(createEar(), [1, 0.02], [2, speech(0.35, 0.02)]).at(-1)![0]).toBe(
    'speaking',
  );
});
