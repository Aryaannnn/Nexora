import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startDrawing } from './draw-loop';

let frames: Map<number, (at: number) => void>;
let resize: () => void;
let showOnScreen: (isIntersecting: boolean) => void;
let isTabHidden: boolean;
const draw = vi.fn();
let now = 0;

/** Lets the browser paint once, and says how many pictures were drawn. */
function paint(passed = 34): number {
  draw.mockClear();
  const waiting = [...frames.values()];
  frames.clear();
  now += passed;
  waiting.forEach((callback) => callback(now));
  return draw.mock.calls.length;
}
function hideTab(isHidden: boolean) {
  isTabHidden = isHidden;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  frames = new Map();
  isTabHidden = false;
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: (at: number) => void) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (frame: number) => frames.delete(frame));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        showOnScreen = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isTabHidden);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const start = (isStill: boolean) =>
  startDrawing(document.createElement('canvas'), {
    ...{ draw, isStill, maxSharpness: 1, perSecond: 30 },
  });

describe('drawing on a canvas', () => {
  it('goes on for as long as the canvas is there', () => {
    const stop = start(false);
    expect([paint(), paint()]).toEqual([1, 1]);
    stop();
    expect(paint()).toBe(0);
  });

  it('does not draw more pictures than needed on a fast screen', () => {
    const stop = start(false);
    const pictures = Array.from({ length: 120 }, () => paint(1000 / 120));
    expect(pictures.filter(Boolean)).toHaveLength(30);
    stop();
  });

  it('pauses while the canvas is scrolled away', () => {
    const stop = start(false);
    showOnScreen(false);
    expect(paint()).toBe(0);
    showOnScreen(true);
    expect([paint(), paint()]).toEqual([1, 1]);
    stop();
  });

  it('pauses while the tab is hidden', () => {
    const stop = start(false);
    hideTab(true);
    expect(paint()).toBe(0);
    hideTab(false);
    expect([paint(), paint()]).toEqual([1, 1]);
    stop();
  });

  it('draws one still picture for people who want less movement', () => {
    const stop = start(true);
    draw.mockClear();
    resize();
    expect(draw).toHaveBeenCalledTimes(1);
    showOnScreen(true);
    hideTab(false);
    expect(paint()).toBe(0);
    stop();
  });
});
