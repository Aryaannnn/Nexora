interface DrawOptions {
  /** Draws one picture. `at` is a time in milliseconds. */
  draw: (at: number) => void;
  /** One picture instead of a film, for people who want less movement. */
  isStill: boolean;
  /** Sharper than this costs a lot and shows nothing: our pictures are soft. */
  maxSharpness: number;
  /**
   * How many pictures a second are enough. Fast screens ask for 120, and drawing so many
   * makes the AI on the same computer a fifth slower.
   */
  perSecond: number;
}

/**
 * Draws on a canvas again and again, but only while someone can see it: not in a hidden
 * tab, and not when the canvas is scrolled away. Returns a function that ends it.
 */
export function startDrawing(canvas: HTMLCanvasElement, options: DrawOptions) {
  const { draw, isStill, maxSharpness, perSecond } = options;
  // The clock of a screen is not exact, so a picture may come a little early.
  const pause = 1000 / perSecond - 3;
  let last = -Infinity;
  let frame = 0;
  let isOnScreen = true;

  function loop(at: number) {
    if (at - last >= pause) {
      last = at;
      draw(at);
    }
    frame = requestAnimationFrame(loop);
  }

  function restart() {
    cancelAnimationFrame(frame);
    if (!isStill && isOnScreen && !document.hidden) frame = requestAnimationFrame(loop);
  }

  // Also runs once at the start, which draws the first picture.
  const resizing = new ResizeObserver(() => {
    const sharpness = Math.min(devicePixelRatio, maxSharpness);
    canvas.width = Math.round(canvas.clientWidth * sharpness);
    canvas.height = Math.round(canvas.clientHeight * sharpness);
    draw(performance.now()); // A new size empties the canvas.
  });
  const watching = new IntersectionObserver((entries) => {
    isOnScreen = entries.at(-1)?.isIntersecting ?? true;
    restart();
  });
  resizing.observe(canvas);
  watching.observe(canvas);
  document.addEventListener('visibilitychange', restart);
  restart();

  return () => {
    cancelAnimationFrame(frame);
    resizing.disconnect();
    watching.disconnect();
    document.removeEventListener('visibilitychange', restart);
  };
}
