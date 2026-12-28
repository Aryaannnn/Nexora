import { randomBytes } from 'node:crypto';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccessTokens } from '../src/modules/auth/access-token.js';
import { createAuthService, SESSION_DAYS } from '../src/modules/auth/auth.service.js';
import { createSessionsRepository } from '../src/modules/auth/sessions.repository.js';
import { createUsersRepository } from '../src/modules/auth/users.repository.js';
import { buildApp } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

// Every test registers someone, and hashing a password is slow on purpose.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });

const ada = { email: 'ada@example.com', password: 'correct horse battery' };

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let auth: ReturnType<typeof createAuthService>;
let app: Express;
/** The answer to registering, which every test starts with. */
let registered: Response;

beforeAll(async () => {
  database = await connectTestDatabase('sessions');
});
beforeEach(async () => {
  await database.clear();
  auth = createAuthService(
    createUsersRepository(database.db),
    createSessionsRepository(database.db),
    createAccessTokens(randomBytes(32).toString('base64url')),
  );
  app = buildApp({ auth });
  registered = await request(app).post('/api/v1/auth/register').send(ada).expect(201);
});
afterAll(() => database?.close());

const sessions = () => database.db.collection('sessions');
const cookieLine = (response: Response) => response.headers['set-cookie']?.[0] ?? '';
/** What a browser would send back: the name and value, without the settings. */
const cookieOf = (response: Response) => cookieLine(response).split(';')[0]!;

/** The real session ID with a made-up secret: what someone who learned the ID could send. */
const forgedCookie = (response: Response) => {
  const id = cookieOf(response).split('=')[1]!.split('.')[0]!;
  return `refresh_token=${id}.${randomBytes(32).toString('base64url')}`;
};

const refresh = (cookie = '') =>
  request(app).post('/api/v1/auth/refresh').set('cookie', cookie);
const logout = (cookie = '') =>
  request(app).post('/api/v1/auth/logout').set('cookie', cookie);
const me = (response: Response) =>
  request(app)
    .get('/api/v1/me')
    .set('authorization', `Bearer ${response.body.accessToken}`);

describe('the refresh cookie', () => {
  it('is hidden from scripts, other sites and other addresses', () => {
    const line = cookieLine(registered);
    expect(line).toMatch(/^refresh_token=[0-9a-f]{32}\.[\w-]{43}; Path=\/api\/v1\/auth;/);
    expect(line).toContain('HttpOnly');
    expect(line).toContain('SameSite=Strict');
    expect(line).not.toContain('Secure');

    const days =
      (Date.parse(/Expires=([^;]+)/.exec(line)![1]!) - Date.now()) / 86_400_000;
    expect(days).toBeCloseTo(SESSION_DAYS, 2);
  });

  it('is also given at login, and needs HTTPS in production', async () => {
    const production = buildApp({ auth, secureCookies: true });
    const response = await request(production)
      .post('/api/v1/auth/login')
      .send(ada)
      .expect(200);
    expect(cookieLine(response)).toContain('; Secure');
  });

  it('is stored only as a hash and never put in the answer', async () => {
    const token = cookieOf(registered).split('=')[1]!;
    const stored = await sessions().findOne({});
    expect(stored?.refreshTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(token.split('.')[1]);
    expect(registered.text).not.toContain(token);
  });
});

describe('session IDs', () => {
  it('are random, so one ID says nothing about another', async () => {
    await request(app).post('/api/v1/auth/login').send(ada).expect(200);
    const ids = (await sessions().find().toArray()).map(({ _id }) => String(_id));

    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/); // 128 bits.
    // MongoDB's own IDs start with the time, so two in a row begin the same way.
    expect(ids[0]!.slice(0, 8)).not.toBe(ids[1]!.slice(0, 8));
  });
});

describe('POST /api/v1/auth/refresh', () => {
  it('gives a new access token and a new cookie', async () => {
    const renewed = await refresh(cookieOf(registered)).expect(200);

    expect(renewed.body.user).toEqual(registered.body.user);
    expect(cookieOf(renewed)).not.toBe(cookieOf(registered));
    await me(renewed).expect(200);
    await refresh(cookieOf(renewed)).expect(200); // The new cookie works too.
  });

  it('never gives a login to a forged token', async () => {
    const response = await refresh(forgedCookie(registered)).expect(401);
    expect(response.body.accessToken).toBeUndefined();
  });

  it('never extends the 7 days', async () => {
    const before = await sessions().findOne({});
    const renewed = await refresh(cookieOf(registered)).expect(200);
    const after = await sessions().findOne({});
    expect(after?.expiresAt).toEqual(before?.expiresAt);
    expect(/Expires=([^;]+)/.exec(cookieLine(renewed))?.[1]).toBe(
      /Expires=([^;]+)/.exec(cookieLine(registered))?.[1],
    );
  });

  it('ends the session when an old token is used again', async () => {
    const renewed = await refresh(cookieOf(registered)).expect(200);

    const reused = await refresh(cookieOf(registered)).expect(401);
    expect(reused.body.code).toBe('SESSION_OVER');
    expect(cookieLine(reused)).toMatch(/^refresh_token=;.*Expires=Thu, 01 Jan 1970/);

    // The newest tokens stop working too: we cannot know which side is the thief.
    await refresh(cookieOf(renewed)).expect(401);
    await me(renewed).expect(401);
  });

  it('lets only one of two requests use the same token', async () => {
    const cookie = cookieOf(registered);
    const responses = await Promise.all([refresh(cookie), refresh(cookie)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 401]);
    expect(await sessions().countDocuments()).toBe(0);
  });

  it('refuses an expired session, for both tokens', async () => {
    // MongoDB may not have deleted it yet. The API must notice by itself.
    await sessions().updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await me(registered).expect(401);
    await refresh(cookieOf(registered)).expect(401);
  });

  it('asks MongoDB to delete sessions when they expire', async () => {
    expect(await sessions().indexes()).toContainEqual(
      expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
    );
  });

  it.each([
    ['no cookie', ''],
    ['a cookie that makes no sense', 'refresh_token=hello'],
    ['a guessed session', `refresh_token=${'a'.repeat(32)}.${'b'.repeat(43)}`],
    ['an ID in the old format', `refresh_token=${'a'.repeat(24)}.${'b'.repeat(43)}`],
  ])('refuses %s', async (_name, cookie) => {
    await refresh(cookie).expect(401);
    await me(registered).expect(200); // Nobody else's session is affected.
  });
});

describe('POST /api/v1/auth/logout', () => {
  it('blocks the access token at once and clears the cookie', async () => {
    await me(registered).expect(200);

    const response = await logout(cookieOf(registered)).expect(204);
    expect(cookieLine(response)).toMatch(
      /^refresh_token=; Path=\/api\/v1\/auth; Expires=Thu, 01 Jan 1970/,
    );

    await me(registered).expect(401);
    await refresh(cookieOf(registered)).expect(401);
  });

  it('leaves other logins of the same person alone', async () => {
    const phone = await request(app).post('/api/v1/auth/login').send(ada).expect(200);
    await logout(cookieOf(registered)).expect(204);
    await me(phone).expect(200);
  });

  it('does not end the session for a forged token', async () => {
    await logout(forgedCookie(registered)).expect(204); // Gives no hint that it failed.
    await me(registered).expect(200);
    await refresh(cookieOf(registered)).expect(200);
  });

  it('succeeds without a cookie', async () => {
    await logout().expect(204);
  });
});
