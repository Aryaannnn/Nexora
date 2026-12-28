import { randomBytes } from 'node:crypto';
import sessionSchema from '@assistant/contracts/schemas/session.schema.json' with { type: 'json' };
import userSchema from '@assistant/contracts/schemas/user.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCESS_TOKEN_SECONDS,
  createAccessTokens,
} from '../src/modules/auth/access-token.js';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';
import { createSessionsRepository } from '../src/modules/auth/sessions.repository.js';
import { createUsersRepository } from '../src/modules/auth/users.repository.js';
import { buildApp } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

// Hashing a password is slow on purpose, and most of these tests do it several times.
vi.setConfig({ testTimeout: 20_000 });

const ada = { email: 'ada@example.com', password: 'correct horse battery' };
const wrongPassword = { ...ada, password: 'wrong horse battery' };

const secret = randomBytes(32).toString('base64url'); // A new one for every run.
const tokens = createAccessTokens(secret);

const ajv = new Ajv2020({
  schemas: { 'user.schema.json': userSchema },
  formats: {
    email: /^[^@\s]+@[^@\s]+$/,
    'date-time': (value: string) => !Number.isNaN(Date.parse(value)),
  },
});
const isSession = ajv.compile(sessionSchema);
const isUser = ajv.compile(userSchema);

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let app: Express;

beforeAll(async () => {
  database = await connectTestDatabase('auth');
});
beforeEach(async () => {
  await database.clear();
  // A new app for each test, so that login attempts are counted from zero.
  const users = createUsersRepository(database.db);
  const sessions = createSessionsRepository(database.db);
  app = buildApp({ auth: createAuthService(users, sessions, tokens) });
});
afterAll(() => database?.close());

const register = (body: object) => request(app).post('/api/v1/auth/register').send(body);
const login = (body: object) => request(app).post('/api/v1/auth/login').send(body);
const me = (token?: string) => {
  const call = request(app).get('/api/v1/me');
  return token ? call.set('authorization', `Bearer ${token}`) : call;
};

describe('POST /api/v1/auth/register', () => {
  it('creates an account and logs in, using the shared contract', async () => {
    const response = await register(ada).expect(201);

    expect(isSession(response.body), JSON.stringify(isSession.errors)).toBe(true);
    expect(response.body.user.email).toBe(ada.email);
    expect(response.body.expiresInSeconds).toBe(ACCESS_TOKEN_SECONDS);
    expect(response.headers['cache-control']).toBe('no-store');
    await me(response.body.accessToken).expect(200);
  });

  it('stores the email in lowercase and never the password', async () => {
    await register({ ...ada, email: '  ADA@Example.com ' }).expect(201);

    const stored = await database.db.collection('users').findOne({});
    expect(stored?.email).toBe(ada.email);
    expect(stored?.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(stored)).not.toContain(ada.password);
  });

  it('refuses an email that is taken, in any mix of capitals', async () => {
    await register(ada).expect(201);
    const response = await register({ ...ada, email: 'Ada@Example.COM' }).expect(409);
    expect(response.body.code).toBe('EMAIL_TAKEN');
  });

  it('creates one account when the same email registers twice at once', async () => {
    const responses = await Promise.all([register(ada), register(ada)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await database.db.collection('users').countDocuments()).toBe(1);
  });

  it.each([
    ['no body', undefined],
    ['a broken email', { ...ada, email: 'not-an-email' }],
    ['a short password', { ...ada, password: 'short' }],
    ['a very long password', { ...ada, password: 'x'.repeat(129) }],
    ['an object instead of an email', { ...ada, email: { $ne: null } }],
  ])('refuses %s', async (_name, body) => {
    const response = await request(app).post('/api/v1/auth/register').send(body);
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('INVALID_INPUT');
  });
});

describe('POST /api/v1/auth/login', () => {
  beforeEach(() => register(ada).expect(201));

  it('accepts the right password, in any mix of capitals for the email', async () => {
    const response = await login({ ...ada, email: 'ADA@example.com' }).expect(200);
    expect(isSession(response.body), JSON.stringify(isSession.errors)).toBe(true);
    await me(response.body.accessToken).expect(200);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await login(wrongPassword).expect(401);
    const unknown = await login({ ...ada, email: 'nobody@example.com' }).expect(401);

    expect(wrong.body.code).toBe('INVALID_LOGIN');
    // Only the request ID may differ.
    expect(unknown.body).toEqual({ ...wrong.body, requestId: expect.any(String) });
  });
});

describe('GET /api/v1/me', () => {
  it('returns the owner of the token and no secrets', async () => {
    const { body } = await register(ada);
    const response = await me(body.accessToken).expect(200);
    expect(isUser(response.body), JSON.stringify(isUser.errors)).toBe(true);
    expect(response.body).toEqual(body.user);
  });

  it('refuses a missing token', async () => {
    const response = await me().expect(401);
    expect(response.body.code).toBe('NOT_LOGGED_IN');
    expect(response.headers['www-authenticate']).toBe('Bearer');
  });

  it('refuses an expired token', async () => {
    const { body } = await register(ada);
    // Signed with the right secret for a real session. Only its age is wrong.
    const identity = (await tokens.verify(body.accessToken))!;
    const expired = await createAccessTokens(secret, -1).sign(identity);
    await me(expired).expect(401);
  });

  it('refuses a token signed with another secret', async () => {
    const { body } = await register(ada);
    const identity = (await tokens.verify(body.accessToken))!;
    const forged = await createAccessTokens('x'.repeat(32)).sign(identity);
    await me(forged).expect(401);
  });

  it('refuses the token of a deleted account', async () => {
    const { body } = await register(ada);
    await database.db.collection('users').deleteMany({});
    await me(body.accessToken).expect(401);
  });
});

describe('password hashing', () => {
  it('gives the same password a different hash each time', async () => {
    const [first, second] = await Promise.all([
      hashPassword(ada.password),
      hashPassword(ada.password),
    ]);
    expect(first).not.toBe(second);
    expect(await verifyPassword(ada.password, second)).toBe(true);
    expect(await verifyPassword(wrongPassword.password, second)).toBe(false);
  });
});
