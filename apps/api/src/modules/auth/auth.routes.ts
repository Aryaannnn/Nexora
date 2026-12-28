import type { Credentials } from '@assistant/contracts';
import { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../../middleware/require-user.js';
import { AppError } from '../../shared/app-error.js';
import type { AuthService } from './auth.service.js';
import { createLoginLimiter } from './login-limiter.js';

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

/** /api/v1/auth: the two addresses that work without a token. */
export function authRoutes(auth: AuthService): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const session = await auth.register(parse(registerSchema, req.body));
    res.status(201).setHeader('cache-control', 'no-store').json(session);
  });

  router.post('/login', createLoginLimiter(), async (req, res) => {
    const session = await auth.login(parse(loginSchema, req.body));
    res.setHeader('cache-control', 'no-store').json(session);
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
