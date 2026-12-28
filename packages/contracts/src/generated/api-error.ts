/* Generated from schemas/api-error.schema.json. Do not edit by hand. */

/**
 * The one error shape returned by every service.
 */
export interface ApiError {
  /**
   * Stable identifier that code can check, such as NOT_FOUND.
   */
  code: string;
  /**
   * Safe to show to a user. Never contains internal details.
   */
  message: string;
  /**
   * Matches the ID in the logs of every service involved.
   */
  requestId: string;
}
