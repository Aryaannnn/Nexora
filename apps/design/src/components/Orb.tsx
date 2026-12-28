import { useEffect, useRef } from 'react';
import { useApp } from '../data/store';
import { FRAGMENT, VERTEX } from './orb-shader';

export type OrbMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'off';

// speed: how fast the light flows. The other values are explained in the shader.
const MOODS: Record<
  OrbMood,
  { speed: number; energy: number; violet: number; life: number }
> = {
  idle: { speed: 0.7, energy: 0.35, violet: 0.15, life: 1 },
  listening: { speed: 1.1, energy: 0.65, violet: 0, life: 1 },
  thinking: { speed: 2.6, energy: 0.55, violet: 1, life: 1 },
  speaking: { speed: 1.5, energy: 1, violet: 0.35, life: 1 },
  off: { speed: 0.25, energy: 0.1, violet: 0.2, life: 0.12 },
};

interface OrbProps {
  mood?: OrbMood;
  /** Read on every frame, so loudness never causes React to render. */
  getLevel?: () => number;
  className?: string;
}

const silent = () => 0;

/** The heart of the design. A canvas that needs no library, only a small shader. */
export function Orb({ mood = 'idle', getLevel = silent, className }: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ mood, getLevel });
  const still = useApp((state) => state.preferences.still);

  useEffect(() => {
    live.current = { mood, getLevel };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl', { alpha: true, premultipliedAlpha: true });
    if (!canvas || !gl) return; // The CSS ball below stays visible instead.

    const program = buildProgram(gl);
    if (!program) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    // One triangle that covers the whole canvas.
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const places = {
      size: uniform('size'),
      time: uniform('time'),
      level: uniform('level'),
      energy: uniform('energy'),
      violet: uniform('violet'),
      life: uniform('life'),
    };

    const now = { time: 20, level: 0, ...MOODS[live.current.mood] };
    let last = performance.now();
    let frame = 0;
    let isVisible = true;

    function draw(at: number) {
      const seconds = Math.min((at - last) / 1000, 0.05);
      last = at;
      const goal = MOODS[live.current.mood];
      // Move a part of the way each frame, so moods melt into each other.
      const ease = 1 - Math.exp(-seconds * 3.5);
      for (const key of ['speed', 'energy', 'violet', 'life'] as const) {
        now[key] += (goal[key] - now[key]) * ease;
      }
      const level = live.current.getLevel();
      now.level +=
        (level - now.level) * (1 - Math.exp(-seconds * (level > now.level ? 22 : 7)));
      now.time += seconds * now.speed;

      gl!.viewport(0, 0, canvas!.width, canvas!.height);
      gl!.uniform2f(places.size, canvas!.width, canvas!.height);
      for (const key of ['time', 'level', 'energy', 'violet', 'life'] as const) {
        gl!.uniform1f(places[key], now[key]);
      }
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    function loop(at: number) {
      draw(at);
      frame = requestAnimationFrame(loop);
    }

    const isStill = still || matchMedia('(prefers-reduced-motion: reduce)').matches;
    function run() {
      cancelAnimationFrame(frame);
      last = performance.now();
      if (isStill) {
        Object.assign(now, MOODS[live.current.mood]);
        draw(last);
      } else if (isVisible && !document.hidden) {
        frame = requestAnimationFrame(loop);
      }
    }

    const resize = new ResizeObserver(() => {
      // Sharper than this costs a lot and shows nothing: the picture is soft anyway.
      const scale = Math.min(devicePixelRatio, 1.5);
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      run();
    });
    resize.observe(canvas);
    // Do not draw what nobody sees.
    const visibility = new IntersectionObserver(([entry]) => {
      isVisible = entry?.isIntersecting ?? true;
      run();
    });
    visibility.observe(canvas);
    document.addEventListener('visibilitychange', run);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility.disconnect();
      document.removeEventListener('visibilitychange', run);
      gl.deleteProgram(program);
    };
    // When everything stands still, a new mood needs one new drawing.
  }, [still, still && mood]);

  return (
    <div className={`relative aspect-square ${className ?? ''}`} aria-hidden="true">
      <div className="absolute inset-[21%] rounded-full bg-[radial-gradient(circle_at_35%_30%,#7fd8ff,#2b5fe0_45%,#0a1030_80%)] opacity-40" />
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
    </div>
  );
}

function buildProgram(gl: WebGLRenderingContext): WebGLProgram | undefined {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return undefined;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : undefined;
}
