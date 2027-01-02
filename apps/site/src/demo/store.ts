import type { Conversation, Memory, Message, Task } from '@assistant/contracts';
import {
  ringNow,
  seenAt,
  startReminder,
  type Schedule,
} from '../../../api/src/modules/reminders/schedule';
import { browserTimeZone } from '../../../web/src/features/chat/time-zone';
import { FILES, type SampleFile } from './files';
import { toDay } from '../../../web/src/features/tasks/days';
import { answerTo, inDays } from './prepared';
import { finishedAnswer } from './writer';

export interface DemoChat extends Conversation {
  messages: Message[];
}

/** With the same schedule as in our database. */
export interface DemoTask extends Task {
  schedule?: Schedule;
}

export interface DemoData {
  chats: DemoChat[];
  tasks: DemoTask[];
  deletedFiles: string[];
  memories: Memory[];
  isMemoryOn: boolean;
}

const KEY = 'nexora-demo';

/** Kept in this browser tab only, so that a refresh loses nothing. */
export function load(): DemoData {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) {
      // A tab from before may not have everything.
      const data = { ...firstData(), ...(JSON.parse(saved, withDates) as DemoData) };
      // Whatever was being written ended with the old page.
      data.chats.forEach((chat) => (chat.isAnswering = false));
      return data;
    }
  } catch {
    // Storage may be switched off. The demo then starts afresh each time.
  }
  return firstData();
}

/** JSON has no dates, and the schedule of a reminder needs them. */
const MOMENTS = ['next', 'again', 'wakeAt', 'at'];
const withDates = (key: string, value: unknown) =>
  MOMENTS.includes(key) && typeof value === 'string' ? new Date(value) : value;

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

/** What a visitor finds: one chat from yesterday, a few tasks and a few memories. */
function firstData(): DemoData {
  const question = 'When is the best time to water my plants?';
  const moment = new Date();
  moment.setDate(moment.getDate() - 1);
  const createdAt = moment.toISOString();
  const task = (
    id: string,
    title: string,
    days: number,
    rest: Partial<DemoTask> = {},
  ): DemoTask => ({
    ...{ id, title, due: inDays(days), priority: 'medium', isDone: false },
    ...rest,
  });
  // One was missed this morning, or last night, and one comes every day.
  const timeZone = browserTimeZone();
  const early = new Date();
  early.setHours(early.getHours() - 3);
  const at = (time: string, weekdays: number[]) => ({
    ...{ day: toDay(early), time, timeZone, weekdays },
  });
  const before = new Date(early.getTime() - 60_000);
  const missed = startReminder(at(early.toTimeString().slice(0, 5), []), before);
  const daily = startReminder(at('20:00', [1, 2, 3, 4, 5, 6, 7]), new Date());
  const memory = (text: string, type: Memory['type']): Memory => ({
    ...{ id: crypto.randomUUID(), text, type, createdAt },
    ...{ isPaused: false, changedAt: null },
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
      task('task-2', 'Buy soil for the balcony', 0, {
        ...(missed && { schedule: seenAt(ringNow(missed, new Date()), new Date()) }),
      }),
      task('task-6', 'Water the balcony plants', 0, {
        ...(daily && { due: null, schedule: daily }),
      }),
      task('task-3', 'Call the dentist', 2),
      task('task-4', 'Sort the holiday photos', 6, { priority: 'low' }),
      task('task-5', 'Pay the garden fee', -1, { isDone: true }),
    ],
    deletedFiles: [],
    memories: [
      memory('I prefer short answers', 'preference'),
      memory('I am vegetarian', 'about-me'),
      memory('My garden plot is number 14', 'project'),
      memory('I study biology in the evening', 'about-me'),
    ],
    isMemoryOn: true,
  };
}
