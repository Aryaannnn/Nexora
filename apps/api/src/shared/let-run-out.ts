import type { Request } from 'express';
import { once } from 'node:events';

const RUN_OUT_MS = 10_000;

/**
 * Lets the rest of a refused file run into nothing. Otherwise the browser is still sending
 * when the answer comes, and shows a network error instead of the reason.
 */
export async function letRunOut(req: Request): Promise<void> {
  if (req.complete) return;
  req.resume();
  const signal = AbortSignal.timeout(RUN_OUT_MS);
  await once(req, 'end', { signal }).catch(() => {});
}
