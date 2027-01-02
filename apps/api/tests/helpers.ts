import { createApp } from '../src/app.js';
import type { AuthService } from '../src/modules/auth/auth.service.js';
import type { CardsService } from '../src/modules/cards/cards.service.js';
import type { Plans } from '../src/modules/cards/plans.js';
import type { ChatService } from '../src/modules/chat/chat.service.js';
import type { Library } from '../src/modules/chat/sources.js';
import type { DocumentsService } from '../src/modules/documents/documents.service.js';
import type { Dependency } from '../src/modules/health/health.service.js';
import type { MemoriesService } from '../src/modules/memories/memories.service.js';
import type { ChatMemories } from '../src/modules/memories/memory-tools.js';
import type { RemindersService } from '../src/modules/reminders/reminders.service.js';
import type { SpeechService } from '../src/modules/speech/speech.service.js';
import type { VoiceService } from '../src/modules/speech/voice.service.js';
import type { TaskTools } from '../src/modules/tasks/task-tools.js';
import type { TasksService } from '../src/modules/tasks/tasks.service.js';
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
  latestReceipt: notAvailable,
  send: notAvailable,
  regenerate: notAvailable,
  edit: notAvailable,
  stop: notAvailable,
  stopAll: async () => {},
};

/** For tests that are not about documents. */
export const noDocuments: DocumentsService = {
  upload: notAvailable,
  list: notAvailable,
  find: notAvailable,
  text: notAvailable,
  delete: notAvailable,
  progress: notAvailable,
  unsearchable: notAvailable,
  retry: notAvailable,
  search: notAvailable,
};

/** For tests that are not about memories. */
export const noMemories: MemoriesService = {
  list: notAvailable,
  add: notAvailable,
  save: notAvailable,
  undo: notAvailable,
  decline: notAvailable,
  change: notAvailable,
  delete: notAvailable,
  deleteAll: notAvailable,
  isOn: notAvailable,
  setOn: notAvailable,
};

/** For tests that are not about reminders. */
export const noReminders: RemindersService = {
  ringDue: notAvailable,
  list: notAvailable,
  answer: notAvailable,
};

/** For tests that are not about speaking. */
export const noSpeech: SpeechService = {
  transcribe: notAvailable,
  prepare: notAvailable,
};

export const noVoice: VoiceService = { read: notAvailable };

/** For tests that are not about study plans. */
export const noPlans: Plans = { finish: async () => {}, wasAdded: async () => false };
export const noCards: CardsService = {
  editEmail: notAvailable,
  editPlan: notAvailable,
  answerPlan: notAvailable,
  answerMemory: notAvailable,
};

/** For tests that are not about answers from documents: there are no files. */
export const noLibrary: Library = {
  open: async (userId) => ({
    allowed: { userId, documentId: null, mustSearch: false, files: 0, unfinished: null },
    toSource: () => undefined,
  }),
  missing: async () => [],
};

/** For tests that are not about memories in answers: there are none. */
export const noMemory: ChatMemories = {
  open: () => ({
    ...{ mustSuggest: false, isForgetting: false, cards: new Map(), refused: [] },
    ...{ lock: () => {}, close: async () => {} },
  }),
  pick: async () => ({ memories: [], isComplete: true }),
  missing: async () => [],
};

/** For tests that are not about receipts: the AI service wrote nothing down. */
export const noRecord = async () => undefined;

/** For tests that are not about tasks. */
export const noTasks: TasksService = {
  list: notAvailable,
  add: notAvailable,
  change: notAvailable,
  delete: notAvailable,
};
/** An answer gets a pass, but nothing can be done with it. */
export const noTaskTools: TaskTools = {
  open: async () => ({
    pass: 'the-pass',
    changes: new Map(),
    notes: { isLocked: false, refused: [] },
    lock: () => {},
    close: async () => {},
  }),
  list: notAvailable,
  add: notAvailable,
  complete: notAvailable,
  remind: notAvailable,
};

export function buildApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    logger: silentLogger,
    mongo: up('mongodb'),
    aiService: up('ai-service'),
    auth: noAccounts,
    chat: noChat,
    cards: noCards,
    documents: noDocuments,
    jobs: { claim: notAvailable, report: notAvailable },
    memories: noMemories,
    memoryTools: { suggest: notAvailable },
    reminders: noReminders,
    speech: noSpeech,
    tasks: noTasks,
    taskTools: noTaskTools,
    voice: noVoice,
    serviceSecret: 'only-for-tests',
    secureCookies: false,
    ...overrides,
  });
}
