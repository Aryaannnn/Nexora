import { hkdfSync } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';

// A little longer than the longest answer.
export const PASS_SECONDS = 5 * 60;

const ALGORITHM = 'HS256';
const ISSUER = 'assistant-api';
const AUDIENCE = 'task-tools';

/** Whose tasks the pass opens, and for which answer. */
export interface PassHolder {
  userId: string;
  answerId: string;
}

export interface TaskPasses {
  sign: (holder: PassHolder) => Promise<string>;
  /** Returns undefined if the pass is false or too old. */
  verify: (pass: string) => Promise<PassHolder | undefined>;
}

/**
 * Creates and checks the passes that the AI service shows when Nexora uses a task tool.
 *
 * The key is made from the secret for login tokens, but it is a different key. So a
 * pass can never be used as a login, or a login as a pass. The AI service has neither
 * key: it can show a pass, but it cannot make or change one.
 */
export function createTaskPasses(
  secret: string,
  lifetimeSeconds = PASS_SECONDS,
): TaskPasses {
  const key = new Uint8Array(hkdfSync('sha256', secret, '', 'nexora task pass', 32));

  return {
    sign: ({ userId, answerId }) => {
      const now = Math.floor(Date.now() / 1000);
      return new SignJWT()
        .setProtectedHeader({ alg: ALGORITHM })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setSubject(userId)
        .setJti(answerId)
        .setIssuedAt(now)
        .setExpirationTime(now + lifetimeSeconds)
        .sign(key);
    },

    verify: async (pass) => {
      try {
        const { payload } = await jwtVerify(pass, key, {
          algorithms: [ALGORITHM], // Never let the pass choose its own algorithm.
          issuer: ISSUER,
          audience: AUDIENCE,
          requiredClaims: ['sub', 'jti', 'exp'],
        });
        const { sub, jti } = payload;
        return sub && jti ? { userId: sub, answerId: jti } : undefined;
      } catch (error) {
        if (error instanceof errors.JOSEError) return undefined;
        throw error; // Not about the pass, so it is a bug. Do not hide it.
      }
    },
  };
}
