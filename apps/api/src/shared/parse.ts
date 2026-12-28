import type { z } from 'zod';
import { AppError } from './app-error.js';

/** Checks what a browser sent. Our schemas' messages never repeat what was typed. */
export function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const message = result.error.issues[0]?.message ?? 'The request is not valid.';
  throw new AppError(400, 'INVALID_INPUT', message);
}
