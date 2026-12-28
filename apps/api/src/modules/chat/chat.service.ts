import type {
  AnswerEvent,
  ChatTurn,
  Conversation,
  EditMessage,
  Message,
  SendMessage,
  ToolUse,
} from '@assistant/contracts';
import { AppError } from '../../shared/app-error.js';
import {
  addressesIn,
  describeCards,
  isCard,
  toToolUse,
  type AiTool,
} from '../cards/cards.js';
import type { Plans } from '../cards/plans.js';
import { isRealChange, type Changes, type TaskTools } from '../tasks/task-tools.js';
import type {
  ConversationsRepository,
  StoredConversation,
} from './conversations.repository.js';
import type { MessagesRepository, StoredMessage } from './messages.repository.js';
import { createRunningAnswers, SHUTTING_DOWN } from './running-answers.js';

export interface AskOptions {
  /** Links the logs of both services. */
  requestId: string;
  /** For dates and times in the answer. */
  timeZone: string;
  /** Opens the person's tasks for this answer only. Never show it to the model. */
  taskPass: string;
  /** Fires when nobody wants the answer any more. */
  stopped: AbortSignal;
  /** Receives each piece of the answer, in order. */
  onText: (text: string) => void;
  /** Hears when a tool starts, and again with the same ID when it has ended. */
  onTool: (tool: AiTool) => void;
}

/** Asks the AI for the next message. Fails if it cannot finish, or is stopped. */
export type AskAi = (
  turns: [ChatTurn, ...ChatTurn[]],
  options: AskOptions,
) => Promise<{ isCutOff: boolean }>;

/** Who is waiting for an answer, and how to reach them. */
export interface Listener {
  requestId: string;
  timeZone: string;
  /** Gets every event except "failed": a failure is an ordinary error. */
  emit: (event: AnswerEvent) => void;
}

type Question = Pick<SendMessage, 'id' | 'content'>;

export interface ChatService {
  create: (userId: string) => Promise<Conversation>;
  list: (userId: string) => Promise<Conversation[]>;
  open: (userId: string, id: string) => Promise<Conversation>;
  rename: (userId: string, id: string, title: string) => Promise<Conversation>;
  delete: (userId: string, id: string) => Promise<void>;
  messages: (userId: string, id: string) => Promise<Message[]>;
  /** Saves the message, asks the AI and saves the answer. Can take minutes. */
  send: (
    userId: string,
    id: string,
    message: Question,
    listener: Listener,
  ) => Promise<void>;
  /** Writes the last answer again. The old one stays until the new one is saved. */
  regenerate: (
    userId: string,
    id: string,
    answerId: string,
    listener: Listener,
  ) => Promise<void>;
  /** Changes one of the person's messages, removes all later ones, and answers it. */
  edit: (
    userId: string,
    id: string,
    messageId: string,
    change: Pick<EditMessage, 'content'>,
    listener: Listener,
  ) => Promise<void>;
  /** Stops the answer in this chat, if there is one. The text so far is saved. */
  stop: (userId: string, id: string) => Promise<void>;
  /** For shutting down: stops and saves every answer. */
  stopAll: () => Promise<void>;
}

/** One turn at answering in a chat. Nobody else can answer there meanwhile. */
interface Turn extends Listener {
  /** The ID for a new answer. */
  answerId: string;
  stopped: AbortSignal;
}

type AnswerText = Pick<StoredMessage, 'content' | 'isCutOff' | 'isStopped' | 'tools'>;

/** `problem` is set if there is no usable text. The tools can matter all the same. */
type Written = AnswerText & { problem?: unknown };

const TITLE_LENGTH = 50;

/** The rules of chatting. It knows nothing about HTTP. */
export function createChatService(
  conversations: ConversationsRepository,
  messages: MessagesRepository,
  askAi: AskAi,
  taskTools: Pick<TaskTools, 'open'>,
  plans: Plans,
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
    { id, content }: Question,
  ): Promise<StoredMessage[]> {
    const history = await messages.list(userId, conversationId);
    if (history.at(-1)?.id === id) return history; // Saved by an earlier try.

    const question: StoredMessage = {
      id,
      role: 'user',
      content,
      isCutOff: false,
      isStopped: false,
      tools: [],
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

  /**
   * Asks the AI for the next message and passes everything on. Saves no message. Fails
   * if there is neither text nor a card, unless a task was changed: that must never go
   * unnoticed.
   */
  async function write(
    userId: string,
    history: StoredMessage[],
    { answerId, requestId, timeZone, stopped, emit }: Turn,
  ): Promise<Written> {
    const question = history.at(-1);
    if (!question) throw new Error('there is no question to answer');
    const known = {
      addresses: addressesIn(history),
      wasPlanAdded: await plans.wasAdded(userId, question.id),
    };
    const access = await taskTools.open(userId, answerId, question);
    const tools = new Map<number, ToolUse>();
    let content = '';
    let isCutOff = false;
    let problem: unknown;
    try {
      emit({ type: 'started' });
      const onText = (text: string) => {
        content += text;
        emit({ type: 'text', text });
      };
      const onTool = (fromAi: AiTool) => {
        const tool = toToolUse(fromAi, known);
        const change = access.changes.get(tool.id);
        const complete: ToolUse = change ? { ...tool, status: 'done', change } : tool;
        tools.set(tool.id, complete);
        emit({ type: 'tool', tool: complete });
      };
      const taskPass = access.pass;
      const options = { requestId, timeZone, taskPass, stopped, onText, onTool };
      ({ isCutOff } = await askAi(toTurns(history), options));
    } catch (error) {
      problem = error;
    } finally {
      await access.close(); // From now on the pass is worth nothing.
    }

    const isStopped = problem !== undefined && stopped.aborted;
    // After a real failure the unfinished text is lost.
    content = problem === undefined || isStopped ? content.trimEnd() : '';
    // A finished draft or plan is an answer, even if the sentence after it is missing.
    const isAnswer =
      content !== '' ||
      [...tools.values()].some((tool) => isCard(tool) || tool.name === 'unfinished');
    if (!isAnswer) problem ??= stoppedEarly();
    if (isStopped) problem = isAnswer ? undefined : stoppedEarly();

    const isWorthSaving =
      [...access.changes.values()].some(isRealChange) || [...tools.values()].some(isCard);
    if (problem !== undefined && !isWorthSaving) throw problem;
    return {
      content,
      isCutOff,
      isStopped,
      tools: finalTools(tools, access.changes),
      problem,
    };
  }

  /** Answers the question at the end of the chat, and saves the answer. */
  async function answer(
    userId: string,
    conversationId: string,
    history: StoredMessage[],
    turn: Turn,
  ): Promise<StoredMessage> {
    const question = history.at(-1);
    if (!question) throw new Error('there is no question to answer');
    const { problem, ...text } = await write(userId, history, turn);
    const finished: StoredMessage = {
      id: turn.answerId,
      role: 'assistant',
      ...text,
      createdAt: timeAfter(question),
    };
    const answerTo = question.id;
    if (await messages.add(userId, conversationId, { ...finished, answerTo })) {
      // Someone who pressed Stop knows why there is no text. After a failure, the
      // person must hear about it, although the card of the changed task is saved.
      if (problem !== undefined && !text.isStopped) throw problem;
      return finished;
    }
    // Another try can have been faster if this one took longer than the limit.
    return (await messages.findAnswer(userId, conversationId, answerTo)) ?? finished;
  }

  /**
   * Everything that sending, regenerating and editing share: only the owner, one answer
   * at a time, and a chat that is free again afterwards. `work` returns the answer.
   */
  async function takeTurn(
    userId: string,
    id: string,
    listener: Listener,
    work: (turn: Turn) => Promise<StoredMessage>,
  ): Promise<void> {
    await find(userId, id);
    await plans.finish(userId); // A new answer may replace the plan.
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
      saved = await work({ ...listener, answerId, stopped });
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
    listener.emit({ type: 'done', message: toMessage(saved) });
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
      await plans.finish(userId);
      await messages.deleteAll(userId, id);
      if (!(await conversations.delete(userId, id))) throw notFound();
    },

    messages: async (userId, id) => {
      await find(userId, id);
      await plans.finish(userId);
      return (await messages.list(userId, id)).map(toMessage);
    },

    send: (userId, id, message, listener) =>
      takeTurn(userId, id, listener, async (turn) => {
        // The answer may exist already, if only the connection to the browser broke.
        const existing = await messages.findAnswer(userId, id, message.id);
        if (existing) return existing;
        return answer(userId, id, await saveQuestion(userId, id, message), turn);
      }),

    regenerate: (userId, id, answerId, listener) =>
      takeTurn(userId, id, listener, async (turn) => {
        const history = await messages.list(userId, id);
        const old = history.pop();
        // The page may be out of date, for example after writing in another tab.
        if (old?.id !== answerId || old.role !== 'assistant') {
          throw new AppError(
            409,
            'NOT_THE_LAST_ANSWER',
            'Only the last answer can be written again. Reload the page to see it.',
          );
        }
        const { problem: failure, ...text } = await write(userId, history, turn);
        // A draft that got too long must not push out a good one.
        const isUnfinished = text.tools.some(({ name }) => name === 'unfinished');
        const problem = failure ?? (isUnfinished ? tooLong() : undefined);
        // Half a new answer is worth more than the old one only to someone who chose so.
        const isInterrupted = turn.stopped.reason === SHUTTING_DOWN;
        if (problem !== undefined || isInterrupted) {
          // The old answer stays, but a task that was changed must get its card.
          const changes = text.tools.filter(hasRealChange);
          if (changes.length > 0) {
            const current = (await messages.find(userId, id, old.id)) ?? old;
            const first = Math.max(0, ...current.tools.map((tool) => tool.id)) + 1;
            const added = changes.map((tool, index) => ({ ...tool, id: first + index }));
            const tools = [...current.tools, ...added];
            await messages.replaceAnswer(userId, id, { ...current, tools });
          }
          throw problem ?? stoppedEarly();
        }
        const renewed = { ...old, ...text, createdAt: timeAfter(old) };
        await messages.replaceAnswer(userId, id, renewed);
        return renewed;
      }),

    edit: (userId, id, messageId, { content }, listener) =>
      takeTurn(userId, id, listener, async (turn) => {
        const question = await messages.find(userId, id, messageId);
        if (question?.role !== 'user') {
          throw new AppError(404, 'MESSAGE_NOT_FOUND', 'This message does not exist.');
        }
        await messages.replaceQuestion(userId, id, { ...question, content });
        return answer(userId, id, await messages.list(userId, id), turn);
      }),

    stop: async (userId, id) => {
      await find(userId, id); // Before anything else: is this chat yours?
      await running.stop(id);
    },

    stopAll: () => running.stopAll(),
  };
}

/** Someone else's chat gets the same answer as one that never existed. */
const notFound = () => new AppError(404, 'CHAT_NOT_FOUND', 'This chat does not exist.');

const stoppedEarly = () =>
  new AppError(409, 'STOPPED', 'You stopped this answer before it began.');

const tooLong = () =>
  new AppError(
    502,
    'CUT_OFF',
    'The new draft or plan got too long and was cut off. Ask for a shorter one.',
  );

/**
 * The tools as they are saved. Node.js keeps its own record of the tasks it changed, and
 * that record decides: Stop can come after the change, but before the AI service has
 * said that the tool is done.
 */
function finalTools(seen: ReadonlyMap<number, ToolUse>, changes: Changes): ToolUse[] {
  const tools = new Map(seen);
  for (const [id, change] of changes) {
    const name = change.kind.endsWith('completed') ? 'complete_task' : 'add_task';
    const tool = tools.get(id) ?? { id, name, input: change.task.title };
    tools.set(id, { ...tool, status: 'done', change });
  }
  return [...tools.values()]
    .sort((a, b) => a.id - b.id)
    .map((tool) => (tool.status === 'running' ? { ...tool, status: 'failed' } : tool));
}

const hasRealChange = ({ change }: ToolUse) =>
  change !== undefined && isRealChange(change);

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
  const newestCard = history.findLast(({ tools }) => tools.some(isCard));
  const [first, ...rest] = history.map((message) => {
    const { role, content, tools } = message;
    // With the person's own edits, so that "make it shorter" is about the right text.
    const cards = describeCards(tools, message === newestCard);
    const text = [content, cards].filter(Boolean).join('\n\n');
    return { role, content: text || withoutText(tools) };
  });
  if (!first) throw new Error('a chat without messages cannot be answered');
  return [first, ...rest];
}

/** Tells the model about an answer that ended after a task was changed. */
function withoutText(tools: ToolUse[]): string {
  if (tools.some(({ name }) => name === 'unfinished')) {
    return '(This draft or plan got too long. Nothing of it was kept.)';
  }
  const changes = tools.flatMap(({ change }) =>
    change ? [`${change.kind}: ${change.task.title}`] : [],
  );
  return `(This answer was interrupted. Tasks: ${changes.join('; ')})`;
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

export function toMessage(stored: StoredMessage): Message {
  const { id, role, content, isCutOff, isStopped, tools, createdAt } = stored;
  return {
    id,
    role,
    content,
    isCutOff,
    isStopped,
    tools,
    createdAt: createdAt.toISOString(),
  };
}
