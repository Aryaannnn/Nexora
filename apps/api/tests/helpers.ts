import { createApp } from '../src/app.js';
import type { Dependency } from '../src/modules/health/health.service.js';
import { createLogger } from '../src/shared/logger.js';

export const silentLogger = createLogger('silent');

export const up = (name: string): Dependency => ({ name, ping: async () => undefined });

export const down = (name: string): Dependency => ({
  name,
  ping: async () => {
    throw new Error(`connect ECONNREFUSED ${name}.internal:1234`);
  },
});

/** A dependency that never answers. */
export const frozen = (name: string): Dependency => ({
  name,
  ping: () => new Promise(() => {}),
});

export function buildApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    logger: silentLogger,
    mongo: up('mongodb'),
    aiService: up('ai-service'),
    ...overrides,
  });
}
