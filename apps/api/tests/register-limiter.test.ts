import request from 'supertest';
import { expect, it } from 'vitest';
import { MAX_NEW_ACCOUNTS } from '../src/modules/auth/register-limiter.js';
import { AppError } from '../src/shared/app-error.js';
import { buildApp, noAccounts } from './helpers.js';

const TAKEN = 'taken@example.com';

it('limits how many accounts one address creates, but not its mistakes', async () => {
  const app = buildApp({
    auth: {
      ...noAccounts,
      register: async ({ email }) => {
        if (email === TAKEN) throw new AppError(409, 'EMAIL_TAKEN', 'Taken.');
        const user = { id: '1', email, createdAt: '2026-01-01T00:00:00.000Z' };
        return {
          session: { accessToken: 'token', expiresInSeconds: 900, user },
          refreshToken: 'refresh-token',
          expiresAt: new Date(Date.now() + 60_000),
        };
      },
    },
  });
  const register = (email: string) =>
    request(app)
      .post('/api/v1/auth/register')
      .send({ email, password: 'correct horse battery' });

  for (let count = 0; count < MAX_NEW_ACCOUNTS; count++) {
    await register(TAKEN).expect(409);
    await register(`person${count}@example.com`).expect(201);
  }

  const blocked = await register('one-more@example.com').expect(429);
  expect(blocked.body.code).toBe('TOO_MANY_ACCOUNTS');
  expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
});
