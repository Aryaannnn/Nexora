export type View =
  | 'home'
  | 'chat'
  | 'voice'
  | 'memory'
  | 'documents'
  | 'tasks'
  | 'tools'
  | 'analytics'
  | 'preferences';

export interface Attachment {
  id: string;
  name: string;
  /** Only for pictures: an address that <img> can show. */
  previewUrl?: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'thinking' | 'writing' | 'done' | 'stopped';
  attachments?: Attachment[];
}

export interface Chat {
  id: string;
  title: string;
  /** In words, such as "Today". The real API sends a date. */
  when: string;
  messages: Message[];
}

export const MEMORY_KINDS = ['Personal', 'Preference', 'Goal', 'Project'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export interface Memory {
  id: string;
  kind: MemoryKind;
  text: string;
  source: string;
}

export interface DocumentFile {
  id: string;
  name: string;
  type: 'PDF' | 'DOCX' | 'TXT';
  sizeKb: number;
  pages?: number;
  status: 'reading' | 'indexing' | 'ready' | 'failed';
  progress: number;
}

export const PRIORITIES = ['High', 'Medium', 'Low'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Task {
  id: string;
  title: string;
  priority: Priority;
  /** A local calendar day, YYYY-MM-DD. */
  due: string;
  done: boolean;
}

export interface Tool {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  asksFirst: boolean;
}

export interface Preferences {
  name: string;
  look: 'midnight' | 'carbon';
  glow: number;
  still: boolean;
  model: string;
  answerLength: 'Short' | 'Balanced' | 'Detailed';
  memoryOn: boolean;
  voiceName: string;
  voiceSpeed: number;
}
