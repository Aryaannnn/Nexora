import { createApp } from '../src/app.js';
import type { AuthService } from '../src/modules/auth/auth.service.js';
import type { ChatService } from '../src/modules/chat/chat.service.js';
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

/** For tests that are not about accounts: nobody is ever logged in. */
export const noAccounts: AuthService = {
  register: async () => {
    throw new Error('not available in this test');
  },
  login: async () => {
    throw new Error('not available in this test');
  },
  refresh: async () => {
    throw new Error('not available in this test');
  },
  logout: async () => {},
  authenticate: async () => undefined,
};

const notAvailable = async (): Promise<never> => {
  throw new Error('not available in this test');
};

/** For tests that are not about chatting. */
export const noChat: ChatService = {
  create: notAvailable,
  list: notAvailable,
  open: notAvailable,
  rename: notAvailable,
  delete: notAvailable,
  messages: notAvailable,
  send: notAvailable,
  regenerate: notAvailable,
  edit: notAvailable,
  stop: notAvailable,
  stopAll: async () => {},
};

export function buildApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    logger: silentLogger,
    mongo: up('mongodb'),
    aiService: up('ai-service'),
    auth: noAccounts,
    chat: noChat,
    secureCookies: false,
    ...overrides,
  });
}
