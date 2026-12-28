import type { User } from '@assistant/contracts';
import type { NextFunction, Request, Response } from 'express';
import type { AuthService } from '../modules/auth/auth.service.js';
import { AppError } from '../shared/app-error.js';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set only on routes behind requireUser. */
    user?: User;
  }
}

/** Lets a request through only with a valid token, and notes whose it is. */
export function requireUser(auth: AuthService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const user = token ? await auth.authenticate(token) : undefined;

    if (!user) {
      // Missing, false and expired tokens get one answer. A forger learns nothing.
      res.setHeader('www-authenticate', 'Bearer');
      throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in to continue.');
    }

    req.user = user;
    next();
  };
}
