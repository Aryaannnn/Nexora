import { create } from 'zustand';
import { streamAnswer } from '../services/assistant';
import * as sample from './sample';
import type {
  Attachment,
  Chat,
  DocumentFile,
  Memory,
  Message,
  Preferences,
  Task,
  Tool,
  View,
} from './types';

interface Toast {
  id: string;
  text: string;
  undo?: () => void;
}

interface State {
  view: View;
  chats: Chat[];
  /** null means a new chat that has no messages yet. */
  chatId: string | null;
  isAnswering: boolean;
  memories: Memory[];
  context: Memory[];
  documents: DocumentFile[];
  tasks: Task[];
  suggestions: string[];
  tools: Tool[];
  preferences: Preferences;
  toasts: Toast[];
}

const newId = () => crypto.randomUUID();

export const useApp = create<State>()(() => ({
  view: 'home',
  chats: sample.chats,
  chatId: null,
  isAnswering: false,
  memories: sample.memories,
  context: sample.temporaryContext,
  documents: sample.documents,
  tasks: sample.tasks,
  suggestions: sample.taskSuggestions,
  tools: sample.tools,
  preferences: {
    name: 'Local account',
    look: 'midnight',
    glow: 1,
    still: false,
    model: 'qwen3.5:4b',
    answerLength: 'Balanced',
    memoryOn: true,
    voiceName: '',
    voiceSpeed: 1,
  },
  toasts: [],
}));

const { getState: get, setState: set } = useApp;

// ---- Moving around ----

export function go(view: View): void {
  const wasVoice = get().view === 'voice';
  set({ view });
  // Lets people bookmark a screen and use the browser's Back button. Voice mode leaves
  // no trace, so that Back never opens the microphone screen again.
  if (location.hash === `#${view}`) return;
  if (wasVoice) location.replace(`#${view}`);
  else location.hash = view;
}

export function openChat(chatId: string | null): void {
  set({ chatId });
  go('chat');
}

// ---- Short messages at the edge of the screen ----

export function toast(text: string, undo?: () => void): void {
  const id = newId();
  set(({ toasts }) => ({ toasts: [...toasts, { id, text, undo }].slice(-3) }));
  setTimeout(() => closeToast(id), undo ? 6000 : 3500);
}

export function closeToast(id: string): void {
  set(({ toasts }) => ({ toasts: toasts.filter((item) => item.id !== id) }));
}

// ---- Chat ----

let answering: AbortController | undefined;

const updateChat = (id: string, change: (chat: Chat) => Partial<Chat>) =>
  set(({ chats }) => ({
    chats: chats.map((chat) => (chat.id === id ? { ...chat, ...change(chat) } : chat)),
  }));

const updateMessage = (
  chatId: string,
  messageId: string,
  change: (message: Message) => Partial<Message>,
) =>
  updateChat(chatId, ({ messages }) => ({
    messages: messages.map((message) =>
      message.id === messageId ? { ...message, ...change(message) } : message,
    ),
  }));

async function answer(chatId: string, question: string): Promise<void> {
  const controller = new AbortController();
  answering = controller;
  const reply: Message = {
    id: newId(),
    role: 'assistant',
    content: '',
    status: 'thinking',
  };
  updateChat(chatId, ({ messages }) => ({ messages: [...messages, reply] }));
  set({ isAnswering: true });

  let status: Message['status'] = 'done';
  try {
    await streamAnswer({
      question,
      signal: controller.signal,
      onText: (piece) =>
        updateMessage(chatId, reply.id, ({ content }) => ({
          content: content + piece,
          status: 'writing',
        })),
    });
  } catch {
    status = 'stopped';
  }
  updateMessage(chatId, reply.id, () => ({ status }));
  if (answering === controller) set({ isAnswering: false });
}

export function send(content: string, attachments: Attachment[] = []): void {
  if (get().isAnswering) return;
  const { chatId } = get();
  const existing = get().chats.find((chat) => chat.id === chatId);
  const id = existing?.id ?? newId();
  if (!existing) {
    const title = content.length > 42 ? `${content.slice(0, 42).trimEnd()}…` : content;
    set(({ chats }) => ({
      chats: [{ id, title, when: 'Today', messages: [] }, ...chats],
    }));
  }
  const question: Message = {
    id: newId(),
    role: 'user',
    content,
    status: 'done',
    attachments,
  };
  updateChat(id, ({ messages }) => ({ messages: [...messages, question] }));
  openChat(id);
  void answer(id, content);
}

export function stop(): void {
  answering?.abort();
}

/** Writes the last answer again. */
export function regenerate(chatId: string): void {
  if (get().isAnswering) return;
  const messages = get().chats.find((chat) => chat.id === chatId)?.messages ?? [];
  const index = messages.findLastIndex(({ role }) => role === 'user');
  const question = messages[index];
  if (!question) return;
  updateChat(chatId, () => ({ messages: messages.slice(0, index + 1) }));
  void answer(chatId, question.content);
}

/** Changes a question. Everything after it answered the old one, so it goes. */
export function editMessage(chatId: string, messageId: string, content: string): void {
  if (get().isAnswering) return;
  updateChat(chatId, ({ messages }) => {
    const index = messages.findIndex(({ id }) => id === messageId);
    return {
      messages: messages
        .slice(0, index + 1)
        .map((message) => (message.id === messageId ? { ...message, content } : message)),
    };
  });
  void answer(chatId, content);
}

export const renameChat = (id: string, title: string) =>
  updateChat(id, () => ({ title }));

export function deleteChat(id: string): void {
  const { chats, chatId } = get();
  if (chatId === id) {
    stop();
    set({ chatId: null });
  }
  set({ chats: chats.filter((chat) => chat.id !== id) });
  toast('Chat deleted', () => set({ chats }));
}

/** Keeps a voice conversation as an ordinary chat, so nothing said is lost. */
export function saveVoiceChat(messages: Message[]): void {
  if (messages.length === 0) return;
  const id = newId();
  const title = 'Voice conversation';
  set(({ chats }) => ({
    chats: [{ id, title, when: 'Today', messages }, ...chats],
    chatId: id,
  }));
}

// ---- Memory, tasks and documents: add, change, delete with undo ----

export function saveMemory(memory: Omit<Memory, 'id'> & { id?: string }): void {
  const id = memory.id ?? newId();
  const saved = { ...memory, id };
  set(({ memories }) => ({
    memories: memory.id
      ? memories.map((item) => (item.id === id ? saved : item))
      : [saved, ...memories],
  }));
  toast(memory.id ? 'Memory updated' : 'Memory saved');
}

export function deleteMemory(id: string): void {
  const { memories } = get();
  set({ memories: memories.filter((memory) => memory.id !== id) });
  toast('Memory deleted', () => set({ memories }));
}

/** Moves a passing detail from this chat into the saved memories. */
export function keepContext(id: string): void {
  const { context, memories } = get();
  const kept = context.find((item) => item.id === id);
  if (!kept) return;
  set({
    context: context.filter((item) => item.id !== id),
    memories: [kept, ...memories],
  });
  toast('Moved to saved memories', () => set({ context, memories }));
}

export function saveTask(task: Omit<Task, 'id'> & { id?: string }): void {
  const id = task.id ?? newId();
  const saved = { ...task, id };
  set(({ tasks }) => ({
    tasks: task.id
      ? tasks.map((item) => (item.id === id ? saved : item))
      : [saved, ...tasks],
  }));
}

export function deleteTask(id: string): void {
  const { tasks } = get();
  set({ tasks: tasks.filter((task) => task.id !== id) });
  toast('Task deleted', () => set({ tasks }));
}

export function acceptSuggestion(title: string, due: string): void {
  saveTask({ title, due, priority: 'Medium', done: false });
  set(({ suggestions }) => ({
    suggestions: suggestions.filter((item) => item !== title),
  }));
  toast('Task added');
}

const TYPES: Record<string, DocumentFile['type']> = {
  pdf: 'PDF',
  docx: 'DOCX',
  txt: 'TXT',
};

/** Shows how an upload moves along. The files are not read and go nowhere. */
export function addDocuments(files: File[]): void {
  for (const file of files) {
    const type = TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''];
    if (!type) {
      toast(`${file.name} was not added. Use PDF, DOCX or TXT.`);
      continue;
    }
    const id = newId();
    const document: DocumentFile = {
      id,
      name: file.name,
      type,
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      status: 'reading',
      progress: 0,
    };
    set(({ documents }) => ({ documents: [document, ...documents] }));

    const timer = setInterval(() => {
      const progress = Math.min(
        100,
        (get().documents.find((item) => item.id === id)?.progress ?? 100) + 6,
      );
      const status = progress < 40 ? 'reading' : progress < 100 ? 'indexing' : 'ready';
      set(({ documents }) => ({
        documents: documents.map((item) =>
          item.id === id ? { ...item, progress, status } : item,
        ),
      }));
      if (progress === 100) clearInterval(timer);
    }, 160);
  }
}

export function deleteDocument(id: string): void {
  const { documents } = get();
  set({ documents: documents.filter((document) => document.id !== id) });
  toast('Document deleted', () => set({ documents }));
}

// ---- Settings ----

export const setTool = (id: string, enabled: boolean) =>
  set(({ tools }) => ({
    tools: tools.map((tool) => (tool.id === id ? { ...tool, enabled } : tool)),
  }));

export const setPreferences = (change: Partial<Preferences>) =>
  set(({ preferences }) => ({ preferences: { ...preferences, ...change } }));
