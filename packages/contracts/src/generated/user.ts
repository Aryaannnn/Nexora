/* Generated from schemas/user.schema.json. Do not edit by hand. */

/**
 * An account, as shown to its owner. Never contains the password hash.
 */
export interface User {
  id: string;
  email: string;
  createdAt: string;
}
