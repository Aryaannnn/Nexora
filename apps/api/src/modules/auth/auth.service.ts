import { randomUUID } from 'node:crypto';
import type { Credentials, Session, User } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type { AccessTokens } from './access-token.js';
import { hashPassword, verifyPassword } from './password.js';
import type { StoredUser, UsersRepository } from './users.repository.js';

export interface AuthService {
  register: (credentials: Credentials) => Promise<Session>;
  login: (credentials: Credentials) => Promise<Session>;
  /** Returns the token's owner, or undefined if the token cannot be trusted. */
  authenticate: (token: string) => Promise<User | undefined>;
}

/** The rules of registering and logging in. It knows nothing about HTTP. */
export function createAuthService(
  users: UsersRepository,
  tokens: AccessTokens,
): AuthService {
  let decoyHash: Promise<string> | undefined;

  async function startSession(user: StoredUser): Promise<Session> {
    return {
      accessToken: await tokens.sign(user.id),
      expiresInSeconds: tokens.lifetimeSeconds,
      user: toPublicUser(user),
    };
  }

  return {
    register: async ({ email, password }) => {
      const user = await users.create(email, await hashPassword(password));
      if (!user) {
        throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email exists.');
      }
      return startSession(user);
    },

    login: async ({ email, password }) => {
      const user = await users.findByEmail(email);

      // For an unknown email, check against a hash that nobody knows the password to.
      // Otherwise the faster answer would reveal which emails have an account.
      decoyHash ??= hashPassword(randomUUID());
      const hash = user?.passwordHash ?? (await decoyHash);
      const matches = await verifyPassword(password, hash);

      if (!user || !matches) {
        throw new AppError(401, 'INVALID_LOGIN', 'The email or password is wrong.');
      }
      return startSession(user);
    },

    authenticate: async (token) => {
      const userId = await tokens.verify(token);
      // Look the user up each time: the account may be gone while the token is valid.
      const user = userId && (await users.findById(userId));
      return user ? toPublicUser(user) : undefined;
    },
  };
}

/** Copies fields one by one, so that the password hash can never slip through. */
function toPublicUser({ id, email, createdAt }: StoredUser): User {
  return { id, email, createdAt: createdAt.toISOString() };
}
