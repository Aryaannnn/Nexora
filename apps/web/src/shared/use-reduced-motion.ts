import { useSyncExternalStore } from 'react';

const question = () => window.matchMedia?.('(prefers-reduced-motion: reduce)');

function subscribe(onChange: () => void) {
  const query = question();
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

/** True for someone who asked their computer to show less movement. */
export const useReducedMotion = (): boolean =>
  useSyncExternalStore(subscribe, () => question()?.matches ?? false);
