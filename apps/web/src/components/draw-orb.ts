import { startDrawing } from './draw-loop';
import { FRAGMENT, VERTEX } from './orb-shader';

// speed: how fast the light flows. energy: how bright the orb is.
// force: how much a voice moves it.
export const MOODS = {
  idle: { speed: 0.7, energy: 0.35, violet: 0.15, force: 1 },
  awake: { speed: 1.1, energy: 0.65, violet: 0, force: 1 },
  // Voice mode. Each state must look different from the others.
  listening: { speed: 0.5, energy: 0.6, violet: 0, force: 2 },
  writing: { speed: 1.5, energy: 0.45, violet: 0.4, force: 0 },
  thinking: { speed: 2.4, energy: 0.55, violet: 1, force: 0 },
  speaking: { speed: 1, energy: 0.95, violet: 0.3, force: 1.6 },
  off: { speed: 0.15, energy: 0.1, violet: 0, force: 0 },
};

/** Blue is also the colour of an orb that says nothing. CSS for screens without WebGL. */
export const TONES = {
  blue: { amber: 0, grey: 0, ball: '#7fd8ff,#2b5fe0 45%,#0a1030 80%' },
  amber: { amber: 1, grey: 0, ball: '#ffe2a3,#d07a12 45%,#2a1405 80%' },
  grey: { amber: 0, grey: 1, ball: '#dfe4ee,#69728a 45%,#141824 80%' },
};

/** The numbers for one look of the orb. */
export function lookOf(mood: keyof typeof MOODS, tone: keyof typeof TONES) {
  const { amber, grey } = TONES[tone];
  return { ...MOODS[mood], amber, grey };
}

/**
 * Draws the orb until the returned function is called. `goal` is asked before each
 * picture, so a new look melts into the old one. The website uses this without React.
 */
export function drawOrb(
  canvas: HTMLCanvasElement,
  goal: () => ReturnType<typeof lookOf>,
  isStill: boolean,
  voice: () => number = () => 0,
): (() => void) | undefined {
  // Without a graphics card this would keep the processor busy, which the AI needs.
  const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
  const program = gl && buildProgram(gl);
  if (!gl || !program) return undefined; // The CSS ball below stays visible.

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
    amber: gl.getUniformLocation(program, 'amber'),
    grey: gl.getUniformLocation(program, 'grey'),
    voice: gl.getUniformLocation(program, 'voice'),
  };
  const now = { time: 20, voice: 0, ...goal() };
  let last = performance.now();

  function draw(at: number) {
    const seconds = Math.min(Math.max(at - last, 0) / 1000, 0.05);
    last = at;
    // Move a part of the way each frame, so the moods melt into each other.
    const step = 1 - Math.exp(-seconds * 3.5);
    for (const key of ['speed', 'energy', 'violet', 'amber', 'grey', 'force'] as const) {
      now[key] += (goal()[key] - now[key]) * step;
    }
    // Faster than a mood, because a voice changes with each word.
    const follow = 1 - Math.exp(-seconds * (now.force > 1 ? 12 : 3.5));
    now.voice += (voice() * now.force - now.voice) * follow;
    now.time += seconds * (now.speed + now.voice * 0.8);

    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.uniform2f(inputs.size, canvas.width, canvas.height);
    gl!.uniform1f(inputs.time, now.time);
    gl!.uniform1f(inputs.energy, now.energy);
    gl!.uniform1f(inputs.violet, now.violet);
    gl!.uniform1f(inputs.amber, now.amber);
    gl!.uniform1f(inputs.grey, now.grey);
    gl!.uniform1f(inputs.voice, now.voice);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  const stop = startDrawing(canvas, {
    ...{ draw, isStill, maxSharpness: 1.5 },
    perSecond: 30, // Its light flows slowly.
  });
  return () => {
    stop();
    gl.deleteProgram(program);
  };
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
