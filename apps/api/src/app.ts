import express, { type Express } from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { requestContext } from './middleware/request-context.js';
import { authRoutes, meRoutes } from './modules/auth/auth.routes.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { chatRoutes } from './modules/chat/chat.routes.js';
import type { ChatService } from './modules/chat/chat.service.js';
import { healthRoutes, statusRoutes } from './modules/health/health.routes.js';
import type { Dependency } from './modules/health/health.service.js';
import type { Logger } from './shared/logger.js';

export interface AppDependencies {
  logger: Logger;
  mongo: Dependency;
  aiService: Dependency;
  auth: AuthService;
  chat: ChatService;
  /** Send cookies over HTTPS only. True in production. */
  secureCookies: boolean;
}

/**
 * Builds the Express app without opening a port or connecting to anything.
 * Everything it needs is passed in, so tests can supply fakes.
 *
 * Order matters: Express runs these from top to bottom.
 */
export function createApp({
  logger,
  mongo,
  aiService,
  auth,
  chat,
  secureCookies,
}: AppDependencies): Express {
  const app = express();

  app.use(requestContext(logger)); // First, so that every later step can log.
  app.use(helmet()); // Security headers; also hides "X-Powered-By".
  app.use(express.json({ limit: '100kb' }));

  app.use('/health', healthRoutes([mongo]));
  app.use('/api/v1/status', statusRoutes([mongo, aiService]));
  app.use('/api/v1/auth', authRoutes(auth, secureCookies));
  app.use('/api/v1/me', meRoutes(auth));
  app.use('/api/v1/conversations', chatRoutes(auth, chat));

  app.use(notFound); // Reached only when nothing above answered.
  app.use(errorHandler); // Last, so that it catches errors from everything above.

  return app;
}
