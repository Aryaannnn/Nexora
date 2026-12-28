import type { ApiError } from '@assistant/contracts';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../shared/app-error.js';

/** Runs when no route matched. */
export function notFound(_req: Request, _res: Response): never {
  throw new AppError(404, 'NOT_FOUND', 'This address does not exist.');
}

/**
 * The only place that turns an error into a response.
 * Express 5 also sends rejected promises from async routes here.
 */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Part of the response has already gone out, so the status cannot change.
  // Express's default handler closes the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  const known = toAppError(error);
  if (known.statusCode >= 500) {
    req.log.error({ err: error }, 'request failed');
  }

  const body: ApiError = {
    code: known.code,
    message: known.message,
    requestId: req.requestId,
  };
  res.status(known.statusCode).json(body);
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  // express.json() marks its errors with a `type`.
  const type = (error as { type?: unknown } | null)?.type;
  if (type === 'entity.parse.failed') {
    return new AppError(400, 'INVALID_JSON', 'The request body is not valid JSON.');
  }
  if (type === 'entity.too.large') {
    return new AppError(413, 'BODY_TOO_LARGE', 'The request body is too large.');
  }

  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
}
