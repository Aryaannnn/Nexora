import { createHash, randomBytes } from 'node:crypto';

const SESSION_ID_BYTES = 16; // 128 bits.
const SECRET_BYTES = 32;

/**
 * MongoDB's own IDs contain the time and a counter, so someone who sees one can guess
 * others. Nobody can guess this one, or learn anything from it.
 */
export function createSessionId(): string {
  return randomBytes(SESSION_ID_BYTES).toString('hex');
}

/**
 * A refresh token is "<session ID>.<long random secret>". The ID lets us find the
 * session even when the secret is an old one, which is how we notice a reused token.
 */
export function createRefreshToken(sessionId: string): string {
  return `${sessionId}.${randomBytes(SECRET_BYTES).toString('base64url')}`;
}

/** Returns undefined for anything that does not look like one of our tokens. */
export function sessionIdOf(refreshToken: string | undefined): string | undefined {
  return /^([0-9a-f]{32})\.[\w-]{43}$/.exec(refreshToken ?? '')?.[1];
}

/**
 * Only this hash is stored, so a stolen copy of the database contains no usable
 * tokens. Passwords need slow scrypt because people choose guessable ones. Nobody can
 * guess 32 random bytes, so the fast SHA-256 is enough here.
 */
export function hashRefreshToken(refreshToken: string): string {
  return createHash('sha256').update(refreshToken).digest('hex');
}
