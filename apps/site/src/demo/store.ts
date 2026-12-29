import type { Conversation, Message, Task } from '@assistant/contracts';
import { FILES, type SampleFile } from './files';
import { answerTo, inDays } from './prepared';
import { finishedAnswer } from './writer';

export interface DemoChat extends Conversation {
  messages: Message[];
}

export interface DemoData {
  chats: DemoChat[];
  tasks: Task[];
  deletedFiles: string[];
}

const KEY = 'nexora-demo';

/** Kept in this browser tab only, so that a refresh loses nothing. */
export function load(): DemoData {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) {
      const data = JSON.parse(saved) as DemoData;
      // Whatever was being written ended with the old page.
      data.chats.forEach((chat) => (chat.isAnswering = false));
      return data;
    }
  } catch {
    // Storage may be switched off. The demo then starts afresh each time.
  }
  return firstData();
}

export function save(data: DemoData): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // See above.
  }
}

export function startOver(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Then there is nothing to remove.
  }
  location.hash = '';
  location.reload();
}

export const filesOf = ({ deletedFiles }: DemoData): SampleFile[] =>
  FILES.filter(({ document }) => !deletedFiles.includes(document.id));

/** What a visitor finds: one chat from yesterday, and a few tasks. */
function firstData(): DemoData {
  const question = 'When is the best time to water my plants?';
  const moment = new Date();
  moment.setDate(moment.getDate() - 1);
  const createdAt = moment.toISOString();
  const task = (
    id: string,
    title: string,
    days: number,
    rest: Partial<Task> = {},
  ): Task => ({
    ...{ id, title, due: inDays(days), priority: 'medium', isDone: false },
    ...rest,
  });
  return {
    chats: [
      {
        ...{ id: 'sample', title: question, createdAt, updatedAt: createdAt },
        isAnswering: false,
        messages: [
          {
            ...{ id: 'sample-question', role: 'user', content: question, createdAt },
            ...{ isCutOff: false, isStopped: false, tools: [], sources: [] },
          },
          finishedAnswer('sample-answer', answerTo(question, FILES), createdAt),
        ],
      },
    ],
    tasks: [
      task('task-1', 'Return the library books', 0, { priority: 'high' }),
      task('task-2', 'Buy soil for the balcony', 0),
      task('task-3', 'Call the dentist', 2),
      task('task-4', 'Sort the holiday photos', 6, { priority: 'low' }),
      task('task-5', 'Pay the garden fee', -1, { isDone: true }),
    ],
    deletedFiles: [],
  };
}
