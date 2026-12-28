import { errors, jwtVerify, SignJWT } from 'jose';

export const ACCESS_TOKEN_SECONDS = 15 * 60;

const ALGORITHM = 'HS256';
const ISSUER = 'assistant-api';

/** Whose token it is, and which login it belongs to. */
export interface Identity {
  userId: string;
  sessionId: string;
}

export interface AccessTokens {
  lifetimeSeconds: number;
  sign: (identity: Identity) => Promise<string>;
  /** Returns undefined if the token is false or too old. */
  verify: (token: string) => Promise<Identity | undefined>;
}

/**
 * Creates and checks login tokens.
 *
 * A token is readable by anyone, so it holds only two IDs. The signature is
 * what matters: without the secret, nobody can create or change one.
 */
export function createAccessTokens(
  secret: string,
  lifetimeSeconds = ACCESS_TOKEN_SECONDS,
): AccessTokens {
  const key = new TextEncoder().encode(secret);

  return {
    lifetimeSeconds,

    sign: ({ userId, sessionId }) => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT({ sid: sessionId })
        .setProtectedHeader({ alg: ALGORITHM })
        .setIssuer(ISSUER)
        .setSubject(userId)
        .setIssuedAt(now)
        .setExpirationTime(now + lifetimeSeconds)
        .sign(key);
    },

    verify: async (token) => {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: [ALGORITHM], // Never let the token choose its own algorithm.
          issuer: ISSUER,
          requiredClaims: ['sub', 'sid', 'exp'],
        });
        const { sub, sid } = payload;
        return sub && typeof sid === 'string'
          ? { userId: sub, sessionId: sid }
          : undefined;
      } catch (error) {
        if (error instanceof errors.JOSEError) return undefined;
        throw error; // Not about the token, so it is a bug. Do not hide it.
      }
    },
  };
}
