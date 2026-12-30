import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CALM,
  lightAt,
  LINE_WIDTH,
  move,
  offsetOf,
  type Wave,
  type WaveMode,
} from './draw-wave';
import { VoiceWave } from './VoiceWave';

/** Some seconds of film, with 60 pictures in each. */
function play(from: Wave, mode: WaveMode, level: number, seconds: number): Wave {
  let wave = from;
  for (let step = 0; step < seconds * 60; step += 1) {
    wave = move(wave, mode, level, 1 / 60);
  }
  return wave;
}
/** The highest place of all lines. 1 is the edge of the drawing. */
const heightOf = (wave: Wave) =>
  Math.max(
    ...[0, 1, 2].flatMap((line) =>
      Array.from({ length: 101 }, (_, x) => Math.abs(offsetOf(wave, line, x / 100, 400))),
    ),
  );

describe('the movement', () => {
  it('follows the loudness, and is almost flat in a quiet room', () => {
    const [quiet, normal, loud] = [0.2, 0.5, 0.85].map((level) =>
      heightOf(play(CALM, 'speaking', level, 3)),
    );
    expect(quiet).toBeLessThan(0.1);
    expect(normal).toBeGreaterThan(quiet! * 3);
    expect(loud).toBeGreaterThan(normal! * 1.3);
    expect(heightOf(play(play(CALM, 'speaking', 1, 2), 'speaking', 0, 3))).toBeLessThan(
      0.1,
    );
  });

  it('never jumps, and never leaves its place', () => {
    let wave = CALM;
    let before = offsetOf(wave, 1, 0.4, 400);
    for (let step = 0; step < 300; step += 1) {
      // The worst voice: full loudness and silence, again and again.
      wave = move(wave, 'speaking', step % 20 < 10 ? 1 : 0, 1 / 60);
      const now = offsetOf(wave, 1, 0.4, 400);
      expect(Math.abs(now - before)).toBeLessThan(0.15);
      expect(heightOf(wave)).toBeLessThanOrEqual(1);
      before = now;
    }
  });

  it('is nearly flat while words are written, with a light that crosses it', () => {
    const wave = play(play(CALM, 'speaking', 1, 2), 'writing', 1, 3);
    expect(heightOf(wave)).toBeLessThan(0.08);
    expect(wave.writing).toBeGreaterThan(0.95);
    expect(lightAt(0.5)).toBeLessThan(lightAt(1.5));
  });

  it('has thin lines', () => expect(LINE_WIDTH).toBeLessThan(2));
});

describe('the part', () => {
  let frames: ((at: number) => void)[];
  let isStill: boolean;
  let now: number;
  const stroke = vi.fn();
  function film(seconds: number) {
    act(() => {
      for (let step = 0; step < seconds * 60; step += 1) {
        now += 1000 / 60;
        frames.splice(0).forEach((draw) => draw(now));
      }
    });
  }
  beforeEach(() => {
    frames = [];
    now = performance.now();
    isStill = false;
    stroke.mockClear();
    vi.stubGlobal('requestAnimationFrame', (draw: (at: number) => void) =>
      frames.push(draw),
    );
    vi.stubGlobal('cancelAnimationFrame', () => frames.splice(0));
    class Observer {
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', Observer);
    vi.stubGlobal('IntersectionObserver', Observer);
    vi.stubGlobal(
      'Path2D',
      class {
        lineTo() {}
      },
    );
    vi.stubGlobal('matchMedia', () => ({
      matches: isStill,
      addEventListener() {},
      removeEventListener() {},
    }));
    const gradient = () => ({ addColorStop() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      ...{ clearRect() {}, fillRect() {}, stroke },
      ...{ createLinearGradient: gradient, createRadialGradient: gradient },
    } as unknown as null);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws three lines, and nothing any more after it is gone', () => {
    const { unmount } = render(<VoiceWave mode="speaking" level={() => 0.5} />);
    film(1 / 60);
    expect(stroke).toHaveBeenCalledTimes(3 * 2); // Each one with its soft glow.
    unmount();
    stroke.mockClear();
    film(1);
    expect(stroke).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it('draws fewer pictures while words are written', () => {
    const { rerender } = render(<VoiceWave mode="speaking" level={() => 0.5} />);
    film(1);
    const speaking = stroke.mock.calls.length;
    stroke.mockClear();
    rerender(<VoiceWave mode="writing" level={() => 0} />);
    film(1);
    expect(stroke.mock.calls.length).toBeGreaterThan(0);
    expect(stroke.mock.calls.length).toBeLessThan(speaking * 0.7);
  });

  it('is a simple bar for people who want less movement', async () => {
    isStill = true;
    render(<VoiceWave mode="speaking" level={() => 0.5} />);
    expect(screen.queryByTestId('voice-wave')).toBeNull();
    expect(frames).toHaveLength(0);
    const meter = screen.getByRole('meter', { name: 'Sound level' });
    await waitFor(() => expect(meter.getAttribute('aria-valuenow')).toBe('50'));
    expect(meter.querySelector<HTMLElement>('.bg-electric')?.style.width).toBe('50%');
  });
});
