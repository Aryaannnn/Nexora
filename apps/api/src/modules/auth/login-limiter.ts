import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/app-error.js';

export const MAX_FAILED_LOGINS = 5;
const WINDOW_MS = 15 * 60 * 1000;

/**
 * Stops someone from guessing passwords: after 5 failed logins for one email from one
 * network address, further attempts must wait. Successful logins do not count.
 *
 * The counts live in this process's memory, so a restart clears them. That is enough
 * for one API process; several would need a shared store.
 */
export function createLoginLimiter() {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit: MAX_FAILED_LOGINS,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8', // Includes Retry-After when the limit is reached.
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')} ${emailOf(req)}`,
    handler: (_req, _res, next) => {
      next(
        new AppError(
          429,
          'TOO_MANY_ATTEMPTS',
          'Too many failed logins. Please wait 15 minutes and try again.',
        ),
      );
    },
  });
}

/** Tidied like the real login does it, so "A@b.c" and "a@b.c" share one count. */
function emailOf(req: Request): string {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
}
