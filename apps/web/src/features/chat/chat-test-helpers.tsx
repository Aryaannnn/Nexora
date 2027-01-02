import type {
  AnswerEvent,
  Conversation,
  Document,
  DueReminders,
  Memory,
  Message,
  Receipt,
  SendMessage,
  Session,
  Source,
  Task,
  ToolUse,
} from '@assistant/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, vi } from 'vitest';
import { routes } from '../../app/router';
import { queryClient } from '../../shared/query-client';

export const session: Session = {
  accessToken: 'the-token',
  expiresInSeconds: 900,
  user: { id: '1', email: 'ada@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
};
const NOW = '2026-01-01T00:00:00.000Z';

interface StoredChat extends Conversation {
  messages: Message[];
}

/** Writes an answer: calls `write` for each piece, and may change the saved message. */
export type Ai = (
  write: (text: string) => void,
  useTool: (tool: ToolUse) => void,
  cite: (source: Source) => void,
) => Promise<Partial<Message> | void>;

export const says =
  (...pieces: string[]): Ai =>
  async (write) =>
    pieces.forEach(write);

/** An AI that does what the test says, when it says so. */
export function remoteControlledAi() {
  let write!: (text: string) => void;
  let useTool!: (tool: ToolUse) => void;
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const ai: Ai = (writeText, showTool) =>
    new Promise<void>((resolve, reject) => {
      write = writeText;
      useTool = showTool;
      finish = resolve;
      fail = reject;
    });
  return {
    ai,
    write: (text: string) => act(async () => write(text)),
    useTool: (tool: ToolUse) => act(async () => useTool(tool)),
    /** Writes, and waits until the page shows it. */
    show: async (text: string) => {
      await act(async () => write(text));
      await waitFor(() => expect(bubbles().at(-1)).toContain(text));
    },
    finish: () => act(async () => finish()),
    fail: (error: Error) => act(async () => fail(error)),
  };
}

/** A small stand-in for our API. Tests change `ai` to decide how an answer goes. */
export function createServer() {
  const chats: StoredChat[] = [];
  const sent: SendMessage[] = [];
  const tasks: Task[] = [];
  const reminders: DueReminders = { due: [], nextAt: null };
  const answeredReminders: { id: string; action: string }[] = [];
  const files: Document[] = [];
  const memories: Memory[] = [];
  const changes: { messageId: string; change: string; content?: string }[] = [];
  const cardRequests: { action: string; body: object }[] = [];
  const refuse = (status: number, message: string) =>
    Response.json({ code: 'NO', message, requestId: 'r1' }, { status });
  const state = {
    isOffline: false,
    isMemoryOn: true,
    /** Why the next change of a memory is refused. */
    memoryError: undefined as string | undefined,
    /** Of the newest answer in any chat. */
    latestReceipt: null as Receipt | null,
    /** Why the next request about a card is refused. */
    cardError: undefined as string | undefined,
    beforeCard: async () => {},
    /** How an answer is read aloud. */
    listen: async (_messageId: string, _signal?: AbortSignal | null): Promise<Response> =>
      refuse(503, 'The voice is missing.'),
    ai: says('I am', ' Nexora.'),
    /** Breaks the connection to the browser. The answer itself goes on. */
    cutConnection: () => {},
  };
  const withoutMessages = ({ messages: _messages, ...chat }: StoredChat) => chat;

  function addChat(title: string, ...contents: string[]): StoredChat {
    const messages = contents.map((content, index): Message => {
      const role = index % 2 === 0 ? 'user' : 'assistant';
      const flags = { isCutOff: false, isStopped: false, tools: [], sources: [] };
      return { id: `${title}-${index}`, role, content, ...flags, createdAt: NOW };
    });
    const id = `chat-${chats.length + 1}`;
    const dates = { createdAt: NOW, updatedAt: NOW };
    const chat = { id, title, ...dates, isAnswering: false, messages };
    chats.unshift(chat);
    return chat;
  }

  const stops = new Map<string, () => void>();

  /** Answers like the real API: event by event, and finished even if nobody listens. */
  function streamAnswer(chat: StoredChat, questionId: string, old?: Message): Response {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({ start: (it) => void (output = it) });
    const send = (event: AnswerEvent) =>
      output?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    state.cutConnection = () => {
      output?.close();
      output = undefined;
    };

    const answer: Message = {
      id: old?.id ?? `answer-${questionId}`,
      role: 'assistant',
      content: '',
      isCutOff: false,
      isStopped: false,
      tools: [],
      sources: [],
      createdAt: old ? new Date().toISOString() : NOW,
    };
    const stopped = new Promise<Partial<Message>>((resolve) => {
      stops.set(chat.id, () => resolve({ isStopped: true }));
    });
    const written = state.ai(
      (text) => {
        answer.content += text;
        send({ type: 'text', text });
      },
      (tool) => {
        answer.tools = [...answer.tools.filter(({ id }) => id !== tool.id), tool];
        send({ type: 'tool', tool });
      },
      (source) => {
        answer.sources.push(source);
        send({ type: 'source', source });
      },
    );

    chat.isAnswering = true;
    send({ type: 'started' });
    output?.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
    Promise.race([written, stopped])
      .then((changes) => {
        chat.isAnswering = false;
        const message = { ...answer, ...changes };
        if (old) chat.messages[chat.messages.indexOf(old)] = message;
        else chat.messages.push(message);
        send({ type: 'done', message });
      })
      .catch((error: Error) => {
        chat.isAnswering = false;
        send({ type: 'failed', code: 'AI_FAILED', message: error.message });
      })
      .finally(() => output?.close());
    const headers = { 'content-type': 'text/event-stream' };
    return new Response(body, { headers });
  }

  const fetch = vi.fn(async (address: string, init?: RequestInit) => {
    if (state.isOffline) throw new TypeError('Failed to fetch');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const [, id, part, messageId, change, toolId, ...action] = address
      .replace('/api/v1/', '')
      .split('/');

    if (address.startsWith('/api/v1/reminders')) {
      if (method === 'POST') {
        answeredReminders.push({ id: id!, action: body.action });
        reminders.due = reminders.due.filter((one) => one.id !== id);
      }
      return Response.json(reminders);
    }
    if (address === '/api/v1/documents') return Response.json(files);
    if (address.startsWith('/api/v1/memories')) {
      if (id === 'settings') {
        if (method === 'PATCH') state.isMemoryOn = body.isOn;
        return Response.json({ isOn: state.isMemoryOn });
      }
      if (method === 'GET') return Response.json(memories);
      if (state.memoryError) return refuse(400, state.memoryError);
      if (id === 'delete-all') {
        memories.length = 0;
        return new Response(null, { status: 204 });
      }
      if (method === 'POST') {
        const saved = { isPaused: false, createdAt: NOW, changedAt: null };
        const added: Memory = { id: `memory-${memories.length + 1}`, ...saved, ...body };
        memories.unshift(added);
        return Response.json(added, { status: 201 });
      }
      const memory = memories.find((one) => one.id === id);
      if (!memory) return refuse(404, 'This memory does not exist.');
      if (method === 'PATCH') return Response.json(Object.assign(memory, body));
      memories.splice(memories.indexOf(memory), 1);
      return new Response(null, { status: 204 });
    }
    if (address.startsWith('/api/v1/tasks')) {
      const task = tasks.find((one) => one.id === id);
      if (method === 'GET') return Response.json(tasks);
      if (method === 'POST') {
        const added: Task = { id: `task-${tasks.length + 1}`, isDone: false, ...body };
        tasks.push(added);
        return Response.json(added, { status: 201 });
      }
      if (!task) return refuse(404, 'This task does not exist.');
      if (method === 'PATCH') return Response.json(Object.assign(task, body));
      tasks.splice(tasks.indexOf(task), 1);
      return new Response(null, { status: 204 });
    }

    if (id === 'latest-receipt') return Response.json(state.latestReceipt);
    if (!id && method === 'POST') {
      return Response.json(withoutMessages(addChat('New chat')), { status: 201 });
    }
    if (!id) return Response.json(chats.map(withoutMessages));

    const chat = chats.find((one) => one.id === id);
    if (!chat) return refuse(404, 'This chat does not exist.');
    if (change === 'listen') return state.listen(messageId!, init?.signal);
    if (part === 'stop') {
      stops.get(chat.id)?.();
      return new Response(null, { status: 204 });
    }
    if (change === 'cards') {
      cardRequests.push({ action: action.join('/'), body });
      await state.beforeCard();
      if (state.cardError) return refuse(409, state.cardError);
      const message = chat.messages.find((one) => one.id === messageId)!;
      const tool = message.tools.find((one) => one.id === Number(toolId))!;
      const version = body.version + 1;
      if (action[0] === 'memory') {
        const isSaved = body.choice === 'save';
        const { memoryId: id, text, type } = body;
        if (isSaved) {
          const dates = { createdAt: NOW, changedAt: null };
          memories.unshift({ id, text, type, isPaused: false, ...dates });
        }
        tool.memory = {
          ...tool.memory!,
          ...{ status: isSaved ? 'saved' : 'declined', text: '' },
          memoryId: isSaved ? id : null,
        };
      } else if (action[0] === 'email') tool.email = { ...body, version };
      else if (action[1] === 'answer') {
        tool.plan = {
          ...tool.plan!,
          status: body.choice === 'add' ? 'added' : 'declined',
        };
      } else tool.plan = { ...tool.plan!, steps: body.steps, version };
      return Response.json(message);
    }
    if (change) {
      changes.push({ messageId: messageId!, change, ...body });
      const index = chat.messages.findIndex((message) => message.id === messageId);
      if (change === 'regenerate') {
        return streamAnswer(chat, chat.messages[index - 1]!.id, chat.messages[index]);
      }
      chat.messages.splice(index + 1);
      chat.messages[index] = { ...chat.messages[index]!, content: body.content };
      return streamAnswer(chat, messageId!);
    }
    if (part && method === 'POST') {
      sent.push(body);
      const { id: messageId, content, documents } = body as SendMessage;
      if (!chat.messages.some((message) => message.id === messageId)) {
        const flags = {
          isCutOff: false,
          isStopped: false,
          tools: [],
          sources: [],
          createdAt: NOW,
        };
        const choice = documents && { documents };
        chat.messages.push({ id: messageId, content, role: 'user', ...flags, ...choice });
        if (chat.title === 'New chat') chat.title = content;
      }
      return streamAnswer(chat, messageId);
    }
    if (part) return Response.json(chat.messages);
    if (method === 'DELETE') {
      chats.splice(chats.indexOf(chat), 1);
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH') chat.title = body.title;
    return Response.json(withoutMessages(chat));
  });
  const saved = { chats, files, tasks, memories, reminders, answeredReminders };
  return { state, ...saved, sent, changes, cardRequests, addChat, fetch };
}

export function openPage(address = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

export const box = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
export function write(text: string) {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: 'Enter' });
}
/** The words of each message, without the line with its receipt and "Listen". */
export const bubbles = () =>
  screen
    .queryAllByRole('article')
    .map((bubble) =>
      bubble.textContent.replace(/(No receipt(Listen)?|Receipt: [\w ]+)$/, ''),
    );
export const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
