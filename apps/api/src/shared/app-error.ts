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
