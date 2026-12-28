import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../shared/use-reduced-motion';
import { startDrawing } from './draw-loop';
import { FRAGMENT, VERTEX } from './orb-shader';

// speed: how fast the light flows. energy: how bright the orb is.
const MOODS = {
  idle: { speed: 0.7, energy: 0.35, violet: 0.15 },
  awake: { speed: 1.1, energy: 0.65, violet: 0 },
};

interface OrbProps {
  /** "awake" while someone is writing. */
  mood?: keyof typeof MOODS;
  className?: string;
}

/** The glowing ball. Only decoration, so screen readers skip it. */
export function Orb({ mood = 'idle', className = '' }: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const goal = useRef(MOODS[mood]);
  const isStill = useReducedMotion();

  // The drawing below reads this, so a new mood does not start it all over.
  useEffect(() => {
    goal.current = MOODS[mood];
  }, [mood]);

  useEffect(() => {
    const canvas = canvasRef.current;
    // Without a graphics card this would keep the processor busy, which the AI needs.
    const gl = canvas?.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    const program = gl && buildProgram(gl);
    if (!canvas || !gl || !program) return; // The CSS ball below stays visible.

    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    // One triangle that covers the whole canvas.
    const corners = new Float32Array([-1, -1, 3, -1, -1, 3]);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const inputs = {
      size: gl.getUniformLocation(program, 'size'),
      time: gl.getUniformLocation(program, 'time'),
      energy: gl.getUniformLocation(program, 'energy'),
      violet: gl.getUniformLocation(program, 'violet'),
    };
    const now = { time: 20, ...goal.current };
    let last = performance.now();

    function draw(at: number) {
      const seconds = Math.min(Math.max(at - last, 0) / 1000, 0.05);
      last = at;
      // Move a part of the way each frame, so the moods melt into each other.
      const step = 1 - Math.exp(-seconds * 3.5);
      for (const key of ['speed', 'energy', 'violet'] as const) {
        now[key] += (goal.current[key] - now[key]) * step;
      }
      now.time += seconds * now.speed;

      gl!.viewport(0, 0, canvas!.width, canvas!.height);
      gl!.uniform2f(inputs.size, canvas!.width, canvas!.height);
      gl!.uniform1f(inputs.time, now.time);
      gl!.uniform1f(inputs.energy, now.energy);
      gl!.uniform1f(inputs.violet, now.violet);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    const stop = startDrawing(canvas, { draw, isStill, maxSharpness: 1.5 });
    return () => {
      stop();
      gl.deleteProgram(program);
    };
  }, [isStill]);

  return (
    <div className={`relative aspect-square ${className}`} aria-hidden="true">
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
