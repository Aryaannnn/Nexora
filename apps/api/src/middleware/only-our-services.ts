import type { RequestHandler } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '../shared/app-error.js';

/** Lets in only requests with the secret that our own services share. */
export function onlyOurServices(secret: string): RequestHandler {
  const expected = digest(`Bearer ${secret}`);
  return (req, _res, next) => {
    // An ordinary comparison stops at the first difference, and that timing leaks.
    if (!timingSafeEqual(digest(req.headers.authorization ?? ''), expected)) {
      throw new AppError(401, 'NOT_ALLOWED', 'This address is only for our own worker.');
    }
    next();
  };
}

const digest = (text: string) => createHash('sha256').update(text).digest();
