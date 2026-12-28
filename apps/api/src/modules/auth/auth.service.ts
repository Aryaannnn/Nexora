import { randomUUID } from 'node:crypto';
import type { Credentials, Session, User } from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type { AccessTokens } from './access-token.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  createRefreshToken,
  createSessionId,
  hashRefreshToken,
  sessionIdOf,
} from './refresh-token.js';
import type { SessionsRepository } from './sessions.repository.js';
import type { StoredUser, UsersRepository } from './users.repository.js';

export const SESSION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** What a login produces. The refresh token travels apart, in a cookie. */
export interface Login {
  session: Session;
  refreshToken: string;
  expiresAt: Date;
}

export interface AuthService {
  register: (credentials: Credentials) => Promise<Login>;
  login: (credentials: Credentials) => Promise<Login>;
  /** Exchanges a refresh token for a new pair of tokens. */
  refresh: (refreshToken: string | undefined) => Promise<Login>;
  logout: (refreshToken: string | undefined) => Promise<void>;
  /** Returns the token's owner, or undefined if the token cannot be trusted. */
  authenticate: (accessToken: string) => Promise<User | undefined>;
}

/** The rules of registering, logging in and logging out. It knows nothing about HTTP. */
export function createAuthService(
  users: UsersRepository,
  sessions: SessionsRepository,
  tokens: AccessTokens,
): AuthService {
  let decoyHash: Promise<string> | undefined;

  async function startSession(user: StoredUser): Promise<Login> {
    const id = createSessionId();
    const refreshToken = createRefreshToken(id);
    // Counted from the login and never extended, so a stolen session cannot live on.
    const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await sessions.create({
      id,
      userId: user.id,
      refreshTokenHash: hashRefreshToken(refreshToken),
      expiresAt,
    });
    return toLogin(user, id, refreshToken, expiresAt);
  }

  async function toLogin(
    user: StoredUser,
    sessionId: string,
    refreshToken: string,
    expiresAt: Date,
  ): Promise<Login> {
    const session = {
      accessToken: await tokens.sign({ userId: user.id, sessionId }),
      expiresInSeconds: tokens.lifetimeSeconds,
      user: toPublicUser(user),
    };
    return { session, refreshToken, expiresAt };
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

    refresh: async (oldToken) => {
      const id = sessionIdOf(oldToken);
      if (!oldToken || !id) throw sessionOver();

      const newToken = createRefreshToken(id);
      const session = await sessions.replaceToken(
        id,
        hashRefreshToken(oldToken),
        hashRefreshToken(newToken),
      );
      const user = session && (await users.findById(session.userId));

      if (!session || !user) {
        // Each token works once. Seeing one again means that two parties have it, and we
        // cannot tell the owner from a thief. Ending the session stops both.
        await sessions.end(id);
        throw sessionOver();
      }
      return toLogin(user, id, newToken, session.expiresAt);
    },

    logout: async (refreshToken) => {
      const id = sessionIdOf(refreshToken);
      // The ID alone proves nothing. Only the holder of the token may end the session.
      if (refreshToken && id) {
        await sessions.endByToken(id, hashRefreshToken(refreshToken));
      }
    },

    authenticate: async (accessToken) => {
      const identity = await tokens.verify(accessToken);
      if (!identity) return undefined;

      // The token alone would keep working for 15 minutes after a logout. Asking the
      // database each time makes logging out work at once.
      const [isActive, user] = await Promise.all([
        sessions.isActive(identity.sessionId, identity.userId),
        users.findById(identity.userId),
      ]);
      return isActive && user ? toPublicUser(user) : undefined;
    },
  };
}

const sessionOver = () =>
  new AppError(401, 'SESSION_OVER', 'Your session has ended. Please log in again.');

/** Copies fields one by one, so that the password hash can never slip through. */
function toPublicUser({ id, email, createdAt }: StoredUser): User {
  return { id, email, createdAt: createdAt.toISOString() };
}
