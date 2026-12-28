import { useEffect, useRef } from 'react';
import { useApp } from '../../data/store';
import { BANDS, type Sound } from '../../services/voice';

const LINES = [
  { color: '#5b95ff', reach: 0.17, turn: 0.1, width: 2 },
  { color: '#6be2ff', reach: 0.13, turn: -0.14, width: 1.6 },
  { color: '#a48bff', reach: 0.21, turn: 0.06, width: 1.2 },
];
const POINTS = 220;
const SOFTNESS = 3;

/** Three lines around the orb that bend with the sound. */
export function Waveform({ getSound }: { getSound: () => Sound }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const still = useApp((state) => state.preferences.still);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const isStill = still || matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;

    function draw(at: number) {
      const size = canvas!.width;
      const { level, bands } = getSound();
      const seconds = isStill ? 0 : at / 1000;
      context!.clearRect(0, 0, size, size);
      context!.globalCompositeOperation = 'lighter';
      LINES.forEach(({ color, reach, turn, width }, line) => {
        context!.beginPath();
        for (let i = 0; i <= POINTS; i++) {
          const part = i / POINTS;
          // Walk up the bands and back down, twice, so that the ends of the line meet.
          const place = Math.abs(((part * 2 + line * 0.21) % 1) * 2 - 1) * (BANDS - 1);
          const band = softBand(bands, place);
          const calm = 0.012 * Math.sin(part * 6.283 * 3 + seconds * 0.8 + line * 2);
          const radius = size * (0.335 + 0.012 * line + calm + band * reach * 0.62);
          const angle = part * 6.2832 + seconds * turn;
          const x = size / 2 + Math.cos(angle) * radius;
          const y = size / 2 + Math.sin(angle) * radius;
          if (i === 0) context!.moveTo(x, y);
          else context!.lineTo(x, y);
        }
        context!.closePath();
        context!.strokeStyle = color;
        context!.lineWidth = width * (size / 520);
        context!.globalAlpha = 0.2 + Math.min(0.65, level * 0.9);
        context!.stroke();
      });
    }
    function loop(at: number) {
      draw(at);
      frame = requestAnimationFrame(loop);
    }

    const resize = new ResizeObserver(() => {
      const scale = Math.min(devicePixelRatio, 2);
      canvas.width = canvas.height = Math.round(canvas.clientWidth * scale);
      draw(performance.now());
    });
    resize.observe(canvas);
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [getSound, still]);

  return <canvas ref={ref} aria-hidden="true" className="absolute inset-0 size-full" />;
}

/** The loudness around one place, averaged so that the line bends and never spikes. */
function softBand(bands: Float32Array, place: number): number {
  let sum = 0;
  let weights = 0;
  for (let i = Math.ceil(place - SOFTNESS); i <= place + SOFTNESS; i++) {
    const weight = 1 + Math.cos(((i - place) / SOFTNESS) * Math.PI);
    sum += (bands[Math.min(Math.abs(i), BANDS - 1)] ?? 0) * weight;
    weights += weight;
  }
  return sum / weights;
}
