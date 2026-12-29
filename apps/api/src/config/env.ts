import { z } from 'zod';
import { isLocalAddress } from '../shared/local-address.js';

const secret = z
  .string('is missing; the README shows how to create it')
  .min(32, 'must have at least 32 characters; the README shows how to create it');

// Every setting the API needs, checked once at startup. A missing or malformed
// value stops the program immediately with a clear message, instead of causing a
// confusing failure later in the middle of a user's request.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'must be a MongoDB URI'),
  MONGODB_DATABASE: z.string().min(1).default('assistant'),
  // Where the uploaded files are. Without Docker: the folder "data" in the project.
  DOCUMENTS_DIR: z.string().min(1).default('../../data/documents'),
  // Chats are sent here, so it must never be a server on the internet.
  AI_SERVICE_URL: z
    .url({ protocol: /^https?$/, abort: true })
    .refine(isLocalAddress, 'must be on this computer'),
  // No default on purpose: a known secret would let anyone log in as anybody.
  ACCESS_TOKEN_SECRET: secret,
  // Proves to the AI service that a request comes from us.
  AI_SERVICE_SECRET: secret,
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  // Name the setting and the problem, but never print the value: it may be a secret.
  const problems = result.error.issues.map(
    (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new Error(`Invalid environment variables:\n${problems.join('\n')}`);
}
