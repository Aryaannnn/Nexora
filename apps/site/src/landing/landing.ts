import { drawOrb, lookOf } from '../../../web/src/components/draw-orb';

// The page is complete without this script. It makes the orb move, and gives the voice
// sample a button. Without it, the browser shows its own.
const orb = document.querySelector('#orb canvas');
const chosen = () => {
  const value = document.querySelector<HTMLInputElement>('[name=state]:checked')?.value;
  return value === 'amber' || value === 'grey' ? value : 'blue';
};

if (orb instanceof HTMLCanvasElement) {
  const wantsLess = matchMedia('(prefers-reduced-motion: reduce)');
  let stop: (() => void) | undefined;
  const start = () => {
    stop?.();
    stop = drawOrb(orb, () => lookOf('awake', chosen()), wantsLess.matches);
  };
  start();
  wantsLess.addEventListener('change', start);
  // A still orb is drawn only once, so a new colour needs a new picture.
  document.querySelector('.states')?.addEventListener('change', () => {
    if (wantsLess.matches) start();
  });
}

const button = document.querySelector<HTMLButtonElement>('#hello');
const sound = button?.parentElement?.querySelector('audio');

if (button && sound) {
  const words = button.querySelector('span')!;
  const invitation = words.textContent;
  const show = (isPlaying: boolean) => {
    button.classList.toggle('playing', isPlaying);
    words.textContent = isPlaying ? 'Stop' : invitation;
  };
  sound.controls = false;
  button.hidden = false;
  // It is loaded and played only after a click.
  button.addEventListener('click', () => {
    if (sound.paused) {
      sound.currentTime = 0;
      sound.play().catch(() => (words.textContent = 'The sound did not play'));
    } else sound.pause();
  });
  sound.addEventListener('play', () => show(true));
  sound.addEventListener('pause', () => show(false));
  sound.addEventListener('ended', () => show(false));
}
