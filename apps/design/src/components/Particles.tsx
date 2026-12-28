import { useEffect, useRef } from 'react';
import { useApp } from '../data/store';

const COUNT = 42;

/** Slow specks of light. Few and faint: they should be felt more than seen. */
export function Particles() {
  const ref = useRef<HTMLCanvasElement>(null);
  const still = useApp((state) => state.preferences.still);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const specks = Array.from({ length: COUNT }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 0.5 + Math.random() * 1.3,
      speed: 0.004 + Math.random() * 0.01,
      phase: Math.random() * 6.28,
    }));
    let frame = 0;

    function draw(at: number) {
      const { width, height } = canvas!;
      context!.clearRect(0, 0, width, height);
      context!.fillStyle = '#9cc4ff';
      for (const { x, y, size, speed, phase } of specks) {
        const seconds = at / 1000;
        const up = (((y - seconds * speed) % 1) + 1) % 1;
        const side = x + Math.sin(seconds * 0.2 + phase) * 0.012;
        context!.globalAlpha = 0.16 + 0.22 * Math.abs(Math.sin(seconds * 0.4 + phase));
        context!.beginPath();
        context!.arc(side * width, up * height, size, 0, 6.29);
        context!.fill();
      }
    }
    function loop(at: number) {
      draw(at);
      frame = requestAnimationFrame(loop);
    }

    const resize = new ResizeObserver(() => {
      canvas.width = canvas.clientWidth;
      canvas.height = canvas.clientHeight;
      draw(performance.now());
    });
    resize.observe(canvas);
    if (!still && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      frame = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [still]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}
