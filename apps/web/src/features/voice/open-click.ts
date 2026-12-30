import { wakeSpeaker } from '../speech/player';

const VALID_MS = 3000;
let clickedAt = -Infinity;

/** Browsers allow sound only after a click, so the click that opens voice mode counts. */
export function rememberClick(): void {
  clickedAt = performance.now();
  wakeSpeaker();
}

/** False after a reload, or for somebody who typed the address. They tap the orb first. */
export const wasJustClicked = () => performance.now() - clickedAt < VALID_MS;
