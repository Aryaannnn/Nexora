import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Logger } from '../shared/logger.js';

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
    log: Logger;
  }
}

/**
 * Gives each request an ID and a logger that adds that ID to every line.
 *
 * We always create the ID here and ignore one sent by the browser. Otherwise a
 * caller could choose its own IDs and make the logs misleading.
 */
export function requestContext(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = performance.now();
    req.requestId = randomUUID();
    req.log = logger.child({ requestId: req.requestId });
    res.setHeader('x-request-id', req.requestId);

    // Read the path now: Express changes req.url while it walks through routers.
    // The query string is left out because it can carry personal data.
    const { method, path } = req;

    res.on('finish', () => {
      // Docker asks for /health every few seconds. Those lines would bury the rest.
      // The worker also reports every few seconds while it has a document.
      // And an open page looks for reminders every half minute, like the worker.
      const isRoutine =
        (/^\/(health|internal\/(jobs|reminders))\b/.test(path) ||
          (method === 'GET' && path === '/api/v1/reminders')) &&
        res.statusCode < 400;
      req.log[isRoutine ? 'debug' : 'info'](
        {
          method,
          path,
          statusCode: res.statusCode,
          durationMs: Math.round(performance.now() - startedAt),
        },
        'request finished',
      );
    });

    next();
  };
}
