import { createApp } from './app.js';
import { createAiService } from './clients/ai-service.js';
import { createMongo } from './clients/mongo.js';
import { loadEnv } from './config/env.js';
import { createAccessTokens } from './modules/auth/access-token.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createSessionsRepository } from './modules/auth/sessions.repository.js';
import { createUsersRepository } from './modules/auth/users.repository.js';
import { createCardsService } from './modules/cards/cards.service.js';
import { createPlans } from './modules/cards/plans.js';
import { createChatService } from './modules/chat/chat.service.js';
import { createConversationsRepository } from './modules/chat/conversations.repository.js';
import { createMessagesRepository } from './modules/chat/messages.repository.js';
import { createTaskPasses } from './modules/tasks/task-pass.js';
import { createTaskTools } from './modules/tasks/task-tools.js';
import { createTasksRepository } from './modules/tasks/tasks.repository.js';
import { createTasksService } from './modules/tasks/tasks.service.js';
import { createLogger } from './shared/logger.js';

// The only file that connects real services together and opens a port.
const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);

const mongo = createMongo(env.MONGODB_URI, env.MONGODB_DATABASE);
const aiService = createAiService(env.AI_SERVICE_URL, env.AI_SERVICE_SECRET);
const auth = createAuthService(
  createUsersRepository(mongo.db),
  createSessionsRepository(mongo.db),
  createAccessTokens(env.ACCESS_TOKEN_SECRET),
);
const tasks = createTasksRepository(mongo.db);
const taskTools = createTaskTools(tasks, createTaskPasses(env.ACCESS_TOKEN_SECRET));
const conversations = createConversationsRepository(mongo.db);
const messages = createMessagesRepository(mongo.db);
const plans = createPlans(messages, tasks);
const chat = createChatService(
  conversations,
  messages,
  aiService.askAi,
  taskTools,
  plans,
);

const app = createApp({
  logger,
  mongo: mongo.dependency,
  aiService: aiService.dependency,
  auth,
  chat,
  cards: createCardsService(conversations, messages, tasks, plans),
  tasks: createTasksService(tasks, plans),
  taskTools,
  secureCookies: env.NODE_ENV === 'production',
});

const server = app.listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'could not start');
    process.exit(1);
  }
  logger.info({ port: env.PORT }, 'api started');
});

const SHUTDOWN_LIMIT_MS = 10_000;
let stopping = false;

/** Finishes current requests before exiting, so a deployment does not cut them off. */
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');

  setTimeout(() => {
    logger.error('shutdown took too long, exiting now');
    process.exit(1);
  }, SHUTDOWN_LIMIT_MS).unref();

  // Saves the text so far. Otherwise these chats would stay blocked for minutes.
  const answersSaved = chat.stopAll();

  server.close(async () => {
    await answersSaved.catch((error: unknown) => {
      logger.error({ err: error }, 'could not save the running answers');
    });
    await mongo.client.close();
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown); // Sent by Docker and ECS.
process.on('SIGINT', shutdown); // Sent by Ctrl+C.
