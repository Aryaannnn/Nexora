import { drawOrb, lookOf } from '../../../web/src/components/draw-orb';

// The page is complete without this script. It only makes the orb move.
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
