import { resolve } from 'node:path';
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
import { createDocumentReader } from './clients/document-reader.js';
import { createDocumentJobs } from './modules/documents/document-jobs.js';
import { createDocumentsRepository } from './modules/documents/documents.repository.js';
import { createDocumentsService } from './modules/documents/documents.service.js';
import { createFileStore } from './modules/documents/file-store.js';
import { createChatService } from './modules/chat/chat.service.js';
import { createConversationsRepository } from './modules/chat/conversations.repository.js';
import { createMessagesRepository } from './modules/chat/messages.repository.js';
import { createLibrary } from './modules/chat/sources.js';
import { createMemoriesRepository } from './modules/memories/memories.repository.js';
import { createMemoriesService } from './modules/memories/memories.service.js';
import { createMemoryPicker } from './modules/memories/memory-picker.js';
import { createMemoryTools } from './modules/memories/memory-tools.js';
import { createRemindersService } from './modules/reminders/reminders.service.js';
import { createSpeechService } from './modules/speech/speech.service.js';
import { createVoiceService } from './modules/speech/voice.service.js';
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
const passes = createTaskPasses(env.ACCESS_TOKEN_SECRET);
const taskTools = createTaskTools(tasks, passes);
const conversations = createConversationsRepository(mongo.db);
const messages = createMessagesRepository(mongo.db);
const savedMemories = createMemoriesRepository(mongo.db);
const memories = createMemoriesService(savedMemories, messages.forgetMemory);
const pickMemories = createMemoryPicker(savedMemories, aiService.embedMemories);
const memoryTools = createMemoryTools(savedMemories, passes, pickMemories);
const plans = createPlans(messages, tasks);
const files = createFileStore(resolve(env.DOCUMENTS_DIR));
await files.prepare();
const records = createDocumentsRepository(mongo.db);
const { reader, queue } = createDocumentReader(env.AI_SERVICE_URL, env.AI_SERVICE_SECRET);
const jobs = createDocumentJobs(
  records,
  files,
  reader,
  queue,
  messages.removeQuotes,
  logger,
);
const documents = createDocumentsService(records, files, reader, queue, jobs, logger);
const chat = createChatService(
  conversations,
  messages,
  aiService.askAi,
  taskTools,
  plans,
  createLibrary(documents),
  aiService.collectRecord,
  memoryTools,
);

const app = createApp({
  logger,
  mongo: mongo.dependency,
  aiService: aiService.dependency,
  auth,
  chat,
  cards: createCardsService(conversations, messages, tasks, plans, memories),
  documents,
  jobs,
  memories,
  memoryTools,
  reminders: createRemindersService(tasks),
  speech: createSpeechService(aiService.listen, aiService.prepareVoice),
  tasks: createTasksService(tasks, plans),
  taskTools,
  voice: createVoiceService(messages, aiService.say),
  serviceSecret: env.AI_SERVICE_SECRET,
  secureCookies: env.NODE_ENV === 'production',
});

const server = app.listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'could not start');
    process.exit(1);
  }
  logger.info({ port: env.PORT }, 'api started');
  jobs.start();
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
  const answersSaved = Promise.all([chat.stopAll(), jobs.stop()]);

  server.close(async () => {
    await answersSaved.catch((error: unknown) => {
      logger.error({ err: error }, 'could not save the running work');
    });
    await mongo.client.close();
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown); // Sent by Docker and ECS.
process.on('SIGINT', shutdown); // Sent by Ctrl+C.
