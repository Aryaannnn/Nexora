import express, { type Express } from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { requestContext } from './middleware/request-context.js';
import { authRoutes, meRoutes } from './modules/auth/auth.routes.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { cardRoutes } from './modules/cards/cards.routes.js';
import type { CardsService } from './modules/cards/cards.service.js';
import { chatRoutes } from './modules/chat/chat.routes.js';
import type { ChatService } from './modules/chat/chat.service.js';
import type { DocumentJobs } from './modules/documents/document-jobs.js';
import { documentRoutes } from './modules/documents/documents.routes.js';
import type { DocumentsService } from './modules/documents/documents.service.js';
import { jobRoutes } from './modules/documents/jobs.routes.js';
import { healthRoutes, statusRoutes } from './modules/health/health.routes.js';
import type { Dependency } from './modules/health/health.service.js';
import { memoryRoutes, memoryToolRoutes } from './modules/memories/memories.routes.js';
import type { MemoriesService } from './modules/memories/memories.service.js';
import type { MemoryTools } from './modules/memories/memory-tools.js';
import {
  reminderClockRoutes,
  reminderRoutes,
} from './modules/reminders/reminders.routes.js';
import type { RemindersService } from './modules/reminders/reminders.service.js';
import { speechRoutes } from './modules/speech/speech.routes.js';
import type { SpeechService } from './modules/speech/speech.service.js';
import { voiceRoutes } from './modules/speech/voice.routes.js';
import type { VoiceService } from './modules/speech/voice.service.js';
import type { TaskTools } from './modules/tasks/task-tools.js';
import { taskRoutes, taskToolRoutes } from './modules/tasks/tasks.routes.js';
import type { TasksService } from './modules/tasks/tasks.service.js';
import type { Logger } from './shared/logger.js';

export interface AppDependencies {
  logger: Logger;
  mongo: Dependency;
  aiService: Dependency;
  auth: AuthService;
  chat: ChatService;
  cards: CardsService;
  documents: DocumentsService;
  jobs: Pick<DocumentJobs, 'claim' | 'report'>;
  memories: MemoriesService;
  memoryTools: Pick<MemoryTools, 'suggest'>;
  reminders: RemindersService;
  speech: SpeechService;
  tasks: TasksService;
  taskTools: TaskTools;
  voice: VoiceService;
  /** Proves that a request comes from our own services. */
  serviceSecret: string;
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
  cards,
  documents,
  jobs,
  memories,
  memoryTools,
  reminders,
  speech,
  tasks,
  taskTools,
  voice,
  serviceSecret,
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
  app.use('/api/v1/conversations', cardRoutes(auth, cards));
  app.use('/api/v1/conversations', voiceRoutes(auth, voice));
  app.use('/api/v1/documents', documentRoutes(auth, documents));
  app.use('/api/v1/memories', memoryRoutes(auth, memories));
  app.use('/api/v1/reminders', reminderRoutes(auth, reminders));
  app.use('/api/v1/speech', speechRoutes(auth, speech));
  app.use('/api/v1/tasks', taskRoutes(auth, tasks));
  // The web server passes on only /api, so browsers do not get here. Even if one did,
  // it would need a signed pass.
  app.use('/internal/tasks', taskToolRoutes(taskTools));
  app.use('/internal/memories', memoryToolRoutes(memoryTools));
  app.use('/internal/jobs', jobRoutes(jobs, serviceSecret));
  app.use('/internal/reminders', reminderClockRoutes(reminders, serviceSecret));

  app.use(notFound); // Reached only when nothing above answered.
  app.use(errorHandler); // Last, so that it catches errors from everything above.

  return app;
}
