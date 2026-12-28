/**
 * An error we expected and can describe safely to the user.
 * Anything that is not an AppError is treated as a bug and hidden behind a
 * generic message.
 */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Finds words that are safe to show for any error, also for an unexpected one. */
export function toAppError(error: unknown): AppError {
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
