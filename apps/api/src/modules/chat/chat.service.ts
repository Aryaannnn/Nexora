import type {
  ChatReply,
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

/** Asks the AI for the next message. The request ID links the logs of both services. */
export type AskAi = (
  turns: [ChatTurn, ...ChatTurn[]],
  requestId: string,
) => Promise<ChatReply>;

export interface ChatService {
  create: (userId: string) => Promise<Conversation>;
  list: (userId: string) => Promise<Conversation[]>;
  open: (userId: string, id: string) => Promise<Conversation>;
  rename: (userId: string, id: string, title: string) => Promise<Conversation>;
  delete: (userId: string, id: string) => Promise<void>;
  messages: (userId: string, id: string) => Promise<Message[]>;
  /** Saves the message, asks the AI, and returns the saved answer. Can take minutes. */
  send: (
    userId: string,
    id: string,
    message: SendMessage,
    requestId: string,
  ) => Promise<Message>;
}

const TITLE_LENGTH = 50;

/** The rules of chatting. It knows nothing about HTTP. */
export function createChatService(
  conversations: ConversationsRepository,
  messages: MessagesRepository,
  askAi: AskAi,
): ChatService {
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
      await messages.deleteAll(userId, id);
      if (!(await conversations.delete(userId, id))) throw notFound();
    },

    messages: async (userId, id) => {
      await find(userId, id);
      return (await messages.list(userId, id)).map(toMessage);
    },

    send: async (userId, id, message, requestId) => {
      await find(userId, id);
      const answerId = await conversations.startAnswer(userId, id);
      if (!answerId) {
        throw new AppError(
          409,
          'ALREADY_ANSWERING',
          'Nexora is still answering in this chat. Please wait for it to finish.',
        );
      }

      try {
        // The answer may exist already, if only the connection to the browser broke.
        const earlier = await messages.findAnswer(userId, id, message.id);
        if (earlier) return toMessage(earlier);

        const history = await saveQuestion(userId, id, message);
        const reply = await askAi(toTurns(history), requestId);

        const answer: StoredMessage = {
          id: answerId,
          role: 'assistant',
          content: reply.content,
          isCutOff: reply.isCutOff,
          createdAt: timeAfter(history.at(-1)),
        };
        const isNew = await messages.add(userId, id, { ...answer, answerTo: message.id });
        // Another try can have been faster if this one took longer than the limit.
        const saved = isNew ? answer : await messages.findAnswer(userId, id, message.id);
        return toMessage(saved ?? answer);
      } finally {
        await conversations.finishAnswer(userId, id, answerId);
        // Someone may have deleted the chat while the AI was busy. Then nothing of it
        // may stay behind, not even the answer.
        if (!(await conversations.find(userId, id))) {
          await messages.deleteAll(userId, id);
        }
      }
    },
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
  const { id, role, content, isCutOff, createdAt } = stored;
  return { id, role, content, isCutOff, createdAt: createdAt.toISOString() };
}
