import { startDrawing } from './draw-loop';

/** "speaking" is anybody's voice: the person's, or later Nexora's. */
export type WaveMode = 'speaking' | 'writing';

/** How the wave looks at one moment. */
export interface Wave {
  time: number;
  /** How loud the voice is, 0 to 1, smoothed. */
  loud: number;
  /** 0 is a voice, 1 is the nearly flat line with the small light. */
  writing: number;
}

export const CALM: Wave = { time: 0, loud: 0, writing: 0 };

/** Goes a part of the way in each picture, so nothing ever jumps. */
const toward = (from: number, to: number, speed: number, seconds: number) =>
  from + (to - from) * (1 - Math.exp(-seconds * speed));

/** The wave a moment later. `level` is the real loudness, 0 to 1. */
export function move(now: Wave, mode: WaveMode, level: number, seconds: number): Wave {
  // A quiet room is not quite 0, and must look calm.
  const voice = mode === 'speaking' ? Math.max(0, Math.min(1, (level - 0.2) / 0.6)) : 0;
  return {
    time: now.time + seconds,
    loud: toward(now.loud, voice, voice > now.loud ? 7 : 3, seconds),
    writing: toward(now.writing, mode === 'writing' ? 1 : 0, 5, seconds),
  };
}

const LINES = [
  { colour: '--violet', size: 0.8, bend: 0.85, speed: 1.5, start: 4 },
  { colour: '--electric', size: 1, bend: 1, speed: -1.9, start: 0 },
  { colour: '--cyan', size: 0.65, bend: 1.3, speed: 2.3, start: 2.1 },
];
export const LINE_WIDTH = 1.5;
const GLOW_WIDTH = 5;
/** A full bend of the longest line, in pixels. So it looks the same on every screen. */
const BEND = 170;

/** How far line `index` is from the middle, from -1 to 1. `part` is 0 at the left end. */
export function offsetOf(wave: Wave, index: number, part: number, width: number) {
  const { size, bend, speed, start } = LINES[index]!;
  const x = ((part * width) / BEND) * bend * Math.PI * 2;
  const curve =
    0.7 * Math.sin(x + wave.time * speed + start) +
    0.3 * Math.sin(x * 1.7 - wave.time * speed * 0.7 + start * 2);
  // Flat at both ends, so that it grows out of the line.
  const ends = Math.sin(Math.PI * part);
  return (0.07 + 0.93 * wave.loud) * (1 - 0.6 * wave.writing) * size * curve * ends;
}

/** Where the small light is, 0 to 1. It crosses the line again and again. */
export const lightAt = (time: number) => (time / 2.6) % 1;

/** Draws the wave until the returned function is called. `ask` is asked each time. */
export function drawWave(
  canvas: HTMLCanvasElement,
  ask: () => { mode: WaveMode; level: number },
): (() => void) | undefined {
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const style = getComputedStyle(canvas);
  const colours = LINES.map(({ colour }) => style.getPropertyValue(colour).trim());
  const white = style.getPropertyValue('--ink').trim();

  let wave = CALM;
  let last = performance.now();
  let drawnWidth = 0;
  let paints: CanvasGradient[] = [];

  function draw(at: number) {
    if (!canvas.width || !canvas.height) return; // No room for it now.
    const isResized = canvas.width !== drawnWidth;
    const { mode, level } = ask();
    // Half as many pictures: now the speech model needs the processor.
    if (!isResized && mode === 'writing' && at - last < 30) return;
    wave = move(wave, mode, level, Math.min(Math.max(at - last, 0) / 1000, 0.1));
    last = at;

    if (isResized) {
      drawnWidth = canvas.width;
      paints = colours.map((colour) => fadingAtTheEnds(context!, drawnWidth, colour));
    }
    const { width, height } = canvas;
    const sharpness = height / (canvas.clientHeight || height);
    const space = height / 2 - (GLOW_WIDTH / 2) * sharpness;
    const pixels = width / sharpness;
    const steps = Math.max(24, Math.round(pixels / 6));
    context!.clearRect(0, 0, width, height);
    LINES.forEach((_, index) => {
      const path = new Path2D();
      for (let step = 0; step <= steps; step += 1) {
        const part = step / steps;
        const y = height / 2 + offsetOf(wave, index, part, pixels) * space;
        path.lineTo(part * width, y);
      }
      context!.strokeStyle = paints[index]!;
      context!.globalAlpha = 0.06;
      context!.lineWidth = GLOW_WIDTH * sharpness;
      context!.stroke(path);
      context!.globalAlpha = 0.6 + 0.3 * wave.loud;
      context!.lineWidth = LINE_WIDTH * sharpness;
      context!.stroke(path);
    });

    if (wave.writing > 0.01) {
      const part = lightAt(wave.time);
      const x = part * width;
      const y = height / 2 + offsetOf(wave, 1, part, pixels) * space;
      const size = 9 * sharpness;
      const light = context!.createRadialGradient(x, y, 0, x, y, size);
      light.addColorStop(0, white);
      light.addColorStop(0.2, colours[2]!);
      light.addColorStop(1, 'transparent');
      context!.globalAlpha = wave.writing * Math.sin(Math.PI * part);
      context!.fillStyle = light;
      context!.fillRect(x - size, y - size, size * 2, size * 2);
    }
  }

  return startDrawing(canvas, { draw, isStill: false, maxSharpness: 2, perSecond: 60 });
}

function fadingAtTheEnds(
  context: CanvasRenderingContext2D,
  width: number,
  colour: string,
) {
  const paint = context.createLinearGradient(0, 0, width, 0);
  paint.addColorStop(0, 'transparent');
  paint.addColorStop(0.2, colour);
  paint.addColorStop(0.8, colour);
  paint.addColorStop(1, 'transparent');
  return paint;
}
