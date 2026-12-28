/* Generated from schemas/session.schema.json. Do not edit by hand. */

/**
 * The answer to a successful registration or login.
 */
export interface Session {
  /**
   * Proves who is asking. Send it as: Authorization: Bearer <token>.
   */
  accessToken: string;
  expiresInSeconds: number;
  user: User;
}
/**
 * An account, as shown to its owner. Never contains the password hash.
 */
export interface User {
  id: string;
  email: string;
  createdAt: string;
}
