import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Login } from '../src/modules/auth/auth.service.js';
import { MAX_FAILED_LOGINS } from '../src/modules/auth/login-limiter.js';
import { AppError } from '../src/shared/app-error.js';
import { buildApp, noAccounts } from './helpers.js';

const ada = { email: 'ada@example.com', password: 'right' };
const success: Login = {
  session: {
    accessToken: 'token',
    expiresInSeconds: 900,
    user: { id: '1', email: ada.email, createdAt: '2026-01-01T00:00:00.000Z' },
  },
  refreshToken: 'refresh-token',
  expiresAt: new Date(Date.now() + 60_000),
};

/**
 * The real routes and limiter, with a stand-in that knows one password. Real password
 * checks are slow on purpose, and these tests need many of them.
 */
function buildLogin() {
  const app = buildApp({
    auth: {
      ...noAccounts,
      login: async ({ password }) => {
        if (password === ada.password) return success;
        throw new AppError(401, 'INVALID_LOGIN', 'The email or password is wrong.');
      },
    },
  });
  return (body: object) => request(app).post('/api/v1/auth/login').send(body);
}

describe('login limit', () => {
  it('blocks further attempts after too many failures', async () => {
    const login = buildLogin();
    for (let attempt = 0; attempt < MAX_FAILED_LOGINS; attempt++) {
      await login({ ...ada, password: 'wrong' }).expect(401);
    }

    // Even the right password must wait now, and capitals do not get around it.
    const blocked = await login({ ...ada, email: ' ADA@example.com' }).expect(429);
    expect(blocked.body.code).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Another person is not affected.
    await login({ ...ada, email: 'grace@example.com' }).expect(200);
  });

  it('does not count successful logins', async () => {
    const login = buildLogin();
    for (let attempt = 0; attempt <= MAX_FAILED_LOGINS; attempt++) {
      await login(ada).expect(200);
    }
    await login({ ...ada, password: 'wrong' }).expect(401);
  });
});
