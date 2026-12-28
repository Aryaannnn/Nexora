import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

// How hard each guess is. These numbers need 32 MB of memory per password, which is
// nothing for one login and very expensive for someone trying millions of guesses.
const COST = { N: 2 ** 15, r: 8, p: 3 };
const HASH_BYTES = 32;
const SALT_BYTES = 16;
const MAX_MEMORY = 64 * 1024 * 1024;

/**
 * Turns a password into text that is safe to store. It cannot be turned back.
 *
 * The random salt makes two people with the same password get different hashes. The
 * cost is stored too, so it can be raised later without breaking old accounts.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, COST);
  const { N, r, p } = COST;
  return ['scrypt', N, r, p, salt.toString('base64'), hash.toString('base64')].join('$');
}

/** Repeats the calculation with the stored salt and compares the results. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [name, N, r, p, salt, hash] = stored.split('$');
  if (name !== 'scrypt' || !salt || !hash) throw new Error('Unknown password format');

  const expected = Buffer.from(hash, 'base64');
  const cost = { N: Number(N), r: Number(r), p: Number(p) };
  const actual = await derive(password, Buffer.from(salt, 'base64'), cost);

  // A normal comparison stops at the first difference, and that timing leaks hints.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Node's scrypt, as a promise. It runs in the background and blocks no one else. */
function derive(password: string, salt: Buffer, cost: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, HASH_BYTES, { ...cost, maxmem: MAX_MEMORY }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
