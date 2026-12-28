import type {
  AnswerEvent,
  ChatTurn,
  Conversation,
  Message,
  SendMessage,
} from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import type {
  ConversationsRepository,
  StoredConversation,
} from './conversations.repository.js';
import type { MessagesRepository, StoredMessage } from './messages.repository.js';
import { createRunningAnswers } from './running-answers.js';

export interface AskOptions {
  /** Links the logs of both services. */
  requestId: string;
  /** Fires when nobody wants the answer any more. */
  stopped: AbortSignal;
  /** Receives each piece of the answer, in order. */
  onText: (text: string) => void;
}

/** Asks the AI for the next message. Fails if it cannot finish, or is stopped. */
export type AskAi = (
  turns: [ChatTurn, ...ChatTurn[]],
  options: AskOptions,
) => Promise<{ isCutOff: boolean }>;

export interface ChatService {
  create: (userId: string) => Promise<Conversation>;
  list: (userId: string) => Promise<Conversation[]>;
  open: (userId: string, id: string) => Promise<Conversation>;
  rename: (userId: string, id: string, title: string) => Promise<Conversation>;
  delete: (userId: string, id: string) => Promise<void>;
  messages: (userId: string, id: string) => Promise<Message[]>;
  /**
   * Saves the message, asks the AI and saves the answer. Can take minutes. `emit` gets
   * every event except "failed": a failure is an ordinary error.
   */
  send: (
    userId: string,
    id: string,
    message: SendMessage,
    requestId: string,
    emit: (event: AnswerEvent) => void,
  ) => Promise<void>;
  /** Stops the answer in this chat, if there is one. The text so far is saved. */
  stop: (userId: string, id: string) => Promise<void>;
  /** For shutting down: stops and saves every answer. */
  stopAll: () => Promise<void>;
}

interface AnswerOptions extends Pick<AskOptions, 'requestId' | 'stopped'> {
  emit: (event: AnswerEvent) => void;
}

const TITLE_LENGTH = 50;

/** The rules of chatting. It knows nothing about HTTP. */
export function createChatService(
  conversations: ConversationsRepository,
  messages: MessagesRepository,
  askAi: AskAi,
): ChatService {
  const running = createRunningAnswers();

  async function find(userId: string, id: string): Promise<StoredConversation> {
    const conversation = await conversations.find(userId, id);
    if (!conversation) throw notFound();
    return conversation;
  }

  /** Saves the question, unless this is another try. Returns the chat up to it. */
  async function saveQuestion(
    userId: string,
    conversationId: string,
    { id, content }: SendMessage,
  ): Promise<StoredMessage[]> {
    const history = await messages.list(userId, conversationId);
    if (history.at(-1)?.id === id) return history; // Saved by an earlier try.

    const question: StoredMessage = {
      id,
      role: 'user',
      content,
      isCutOff: false,
      isStopped: false,
      createdAt: timeAfter(history.at(-1)),
    };
    const isNew = await messages.add(userId, conversationId, question);
    if (!isNew) {
      // Answering an older message now would put the answer in the wrong place.
      throw new AppError(409, 'MESSAGE_EXISTS', 'This message was already sent.');
    }
    await conversations.setFirstTitle(userId, conversationId, titleFrom(content));
    return [...history, question];
  }

  /** Saves the question, passes on each piece of the answer, and saves the whole. */
  async function answer(
    userId: string,
    conversationId: string,
    answerId: string,
    message: SendMessage,
    { requestId, stopped, emit }: AnswerOptions,
  ): Promise<StoredMessage> {
    const history = await saveQuestion(userId, conversationId, message);
    emit({ type: 'started' });

    let content = '';
    let isCutOff = false;
    let isStopped = false;
    try {
      const onText = (text: string) => {
        content += text;
        emit({ type: 'text', text });
      };
      ({ isCutOff } = await askAi(toTurns(history), { requestId, stopped, onText }));
    } catch (error) {
      if (!stopped.aborted) throw error; // A real failure. The unfinished text is lost.
      isStopped = true;
    }

    content = content.trimEnd();
    if (!content) {
      throw new AppError(409, 'STOPPED', 'You stopped this answer before it began.');
    }
    const finished: StoredMessage = {
      id: answerId,
      role: 'assistant',
      content,
      isCutOff,
      isStopped,
      createdAt: timeAfter(history.at(-1)),
    };
    const question = { answerTo: message.id };
    if (await messages.add(userId, conversationId, { ...finished, ...question })) {
      return finished;
    }
    // Another try can have been faster if this one took longer than the limit.
    return (await messages.findAnswer(userId, conversationId, message.id)) ?? finished;
  }

  return {
    create: async (userId) => toConversation(await conversations.create(userId)),

    list: async (userId) => (await conversations.list(userId)).map(toConversation),

    open: async (userId, id) => toConversation(await find(userId, id)),

    rename: async (userId, id, title) => {
      const renamed = await conversations.rename(userId, id, title);
      if (!renamed) throw notFound();
      return toConversation(renamed);
    },

    delete: async (userId, id) => {
      // Messages go first. If something fails in between, the chat is still in the
      // list and can be deleted again, so no hidden messages stay behind.
      await find(userId, id);
      await running.stop(id); // Do not keep the computer busy for nothing.
      await messages.deleteAll(userId, id);
      if (!(await conversations.delete(userId, id))) throw notFound();
    },

    messages: async (userId, id) => {
      await find(userId, id);
      return (await messages.list(userId, id)).map(toMessage);
    },

    send: async (userId, id, message, requestId, emit) => {
      await find(userId, id);
      const answerId = await conversations.startAnswer(userId, id);
      if (!answerId) {
        throw new AppError(
          409,
          'ALREADY_ANSWERING',
          'Nexora is still answering in this chat. Please wait for it to finish.',
        );
      }

      const { stopped, end } = running.begin(id);
      let saved: StoredMessage;
      try {
        // The answer may exist already, if only the connection to the browser broke.
        saved =
          (await messages.findAnswer(userId, id, message.id)) ??
          (await answer(userId, id, answerId, message, { requestId, stopped, emit }));
      } finally {
        await conversations.finishAnswer(userId, id, answerId);
        // Someone may have deleted the chat while the AI was busy. Then nothing of it
        // may stay behind, not even the answer.
        if (!(await conversations.find(userId, id))) {
          await messages.deleteAll(userId, id);
        }
        end();
      }
      // Only now, because the browser may send the next message right after this.
      emit({ type: 'done', message: toMessage(saved) });
    },

    stop: async (userId, id) => {
      await find(userId, id); // Before anything else: is this chat yours?
      await running.stop(id);
    },

    stopAll: () => running.stopAll(),
  };
}

/** Someone else's chat gets the same answer as one that never existed. */
const notFound = () => new AppError(404, 'CHAT_NOT_FOUND', 'This chat does not exist.');

/** Now, but always later than the message before, so that the order is never unclear. */
function timeAfter(previous: StoredMessage | undefined): Date {
  return new Date(Math.max(Date.now(), (previous?.createdAt.getTime() ?? 0) + 1));
}

function titleFrom(content: string): string {
  const letters = [...content.trim().replace(/\s+/g, ' ')];
  if (letters.length <= TITLE_LENGTH) return letters.join('');
  return `${letters.slice(0, TITLE_LENGTH).join('').trimEnd()}…`;
}

function toTurns(history: StoredMessage[]): [ChatTurn, ...ChatTurn[]] {
  const [first, ...rest] = history.map(({ role, content }) => ({ role, content }));
  if (!first) throw new Error('a chat without messages cannot be answered');
  return [first, ...rest];
}

function toConversation(stored: StoredConversation): Conversation {
  const { id, title, createdAt, updatedAt, isAnswering } = stored;
  return {
    id,
    title,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    isAnswering,
  };
}

function toMessage(stored: StoredMessage): Message {
  const { id, role, content, isCutOff, isStopped, createdAt } = stored;
  return {
    id,
    role,
    content,
    isCutOff,
    isStopped,
    createdAt: createdAt.toISOString(),
  };
}
