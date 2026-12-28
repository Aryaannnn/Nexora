import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/app-error.js';

export const MAX_NEW_ACCOUNTS = 5;
const WINDOW_MS = 60 * 60 * 1000;

/**
 * Stops one network address from creating accounts in bulk. Only accounts that were
 * really created count, so typing mistakes cost nothing. Like the login limit, the
 * counts live in memory and a restart clears them.
 */
export function createRegisterLimiter() {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit: MAX_NEW_ACCOUNTS,
    skipFailedRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(
        new AppError(
          429,
          'TOO_MANY_ACCOUNTS',
          'Too many new accounts from this network. Please try again in an hour.',
        ),
      );
    },
  });
}
