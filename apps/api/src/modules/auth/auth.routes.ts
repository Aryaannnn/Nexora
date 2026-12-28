import type { Credentials } from '@assistant/contracts';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import type { AuthService, Login } from './auth.service.js';
import { createLoginLimiter } from './login-limiter.js';
import { createRefreshCookie } from './refresh-cookie.js';
import { createRegisterLimiter } from './register-limiter.js';

const MISSING = 'Send an email and a password.';

const email = z
  .string(MISSING)
  .trim()
  .toLowerCase()
  .max(254, 'This email address is too long.')
  .pipe(z.email('Enter a valid email address.'));

const registerSchema = z.object(
  {
    email,
    password: z
      .string(MISSING)
      .min(12, 'Use a password with at least 12 characters.')
      .max(128, 'Use a password with at most 128 characters.'),
  },
  MISSING,
) satisfies z.ZodType<Credentials>;

// Login does not explain the password rules: a short password is simply wrong. The
// upper limit stays, so that nobody can make us hash something enormous.
const loginSchema = z.object(
  { email, password: z.string(MISSING).max(128, 'This password is too long.') },
  MISSING,
) satisfies z.ZodType<Credentials>;

/** /api/v1/auth: everything that starts, renews or ends a login. */
export function authRoutes(auth: AuthService, secureCookies: boolean): Router {
  const router = Router();
  const cookie = createRefreshCookie(secureCookies);

  function sendLogin(res: Response, { session, refreshToken, expiresAt }: Login): void {
    cookie.write(res, refreshToken, expiresAt);
    res.json(session);
  }

  // These answers contain tokens, so nothing on the way may keep a copy.
  router.use((_req, res, next) => {
    res.setHeader('cache-control', 'no-store');
    next();
  });

  router.post('/register', createRegisterLimiter(), async (req, res) => {
    const login = await auth.register(parse(registerSchema, req.body));
    sendLogin(res.status(201), login);
  });

  router.post('/login', createLoginLimiter(), async (req, res) => {
    sendLogin(res, await auth.login(parse(loginSchema, req.body)));
  });

  router.post('/refresh', async (req, res) => {
    try {
      sendLogin(res, await auth.refresh(cookie.read(req)));
    } catch (error) {
      // Remove a cookie that is of no use. Keep it if the problem was ours.
      if (error instanceof AppError) cookie.clear(res);
      throw error;
    }
  });

  // Always succeeds, even without a cookie: the person is logged out either way.
  router.post('/logout', async (req, res) => {
    await auth.logout(cookie.read(req));
    cookie.clear(res);
    res.status(204).end();
  });

  return router;
}

/** /api/v1/me: who am I? */
export function meRoutes(auth: AuthService): Router {
  const router = Router();

  router.get('/', requireUser(auth), (req, res) => {
    res.setHeader('cache-control', 'no-store').json(req.user);
  });

  return router;
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  // Our own messages only. They never repeat what was typed.
  throw new AppError(400, 'INVALID_INPUT', result.error.issues[0]?.message ?? MISSING);
}
