import { errors, jwtVerify, SignJWT } from 'jose';

export const ACCESS_TOKEN_SECONDS = 15 * 60;

const ALGORITHM = 'HS256';
const ISSUER = 'assistant-api';

export interface AccessTokens {
  lifetimeSeconds: number;
  sign: (userId: string) => Promise<string>;
  /** Returns the user's ID, or undefined if the token is false or too old. */
  verify: (token: string) => Promise<string | undefined>;
}

/**
 * Creates and checks login tokens.
 *
 * A token is readable by anyone, so it holds only the user's ID. The signature is
 * what matters: without the secret, nobody can create or change one.
 */
export function createAccessTokens(
  secret: string,
  lifetimeSeconds = ACCESS_TOKEN_SECONDS,
): AccessTokens {
  const key = new TextEncoder().encode(secret);

  return {
    lifetimeSeconds,

    sign: (userId) => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT()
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
          requiredClaims: ['sub', 'exp'],
        });
        return payload.sub;
      } catch (error) {
        if (error instanceof errors.JOSEError) return undefined;
        throw error; // Not about the token, so it is a bug. Do not hide it.
      }
    },
  };
}
