import type { RefusedStep, SentData, Source, Task, ToolUse } from '@assistant/contracts';
import {
  BellPlus,
  CalendarCheck,
  CloudSun,
  FileSearch,
  Mail,
  ShieldAlert,
  type LucideIcon,
} from 'lucide-react';
import { browserTimeZone } from '../../../web/src/features/chat/time-zone';
import { toDay } from '../../../web/src/features/tasks/days';
import type { SampleFile } from './files';

/** One tool of an answer. The page sees it running first, and then as it is here. */
export interface PreparedTool {
  tool: Omit<ToolUse, 'id'>;
  /** What the real Nexora would send before and after the first reply. */
  sent?: SentData[];
  adds?: Omit<Task, 'id' | 'isDone'>;
  refused?: RefusedStep;
}

export interface PreparedAnswer {
  tools?: PreparedTool[];
  sources?: Source[];
  text: string;
}

export interface PreparedQuestion {
  question: string;
  /** The words on the card of the home page. Without them there is no card. */
  card?: { label: string; icon: LucideIcon };
  answer: (files: SampleFile[]) => PreparedAnswer;
}

/** A day such as "2026-12-31", counted from today. */
export function inDays(days: number): string {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return toDay(day);
}

/** An answer from one page of a file, or a plain "not found" if the file was deleted. */
function fromFile(
  files: SampleFile[],
  input: string,
  place: { id: string; page: number; quote: string },
  answer: PreparedAnswer,
): PreparedAnswer {
  const file = files.find(({ document }) => document.id === place.id);
  const search: PreparedTool = {
    tool: {
      name: 'search_documents',
      input,
      status: 'done',
      search: {
        places: file ? 1 : 0,
        files: files.length,
        problem: null,
        model: 'embeddinggemma',
        unfinished: null,
      },
    },
  };
  if (!file) {
    return { tools: [search], text: 'I found nothing about this in your documents.' };
  }
  const { name, kind } = file.document;
  const { page, quote } = place;
  return {
    ...answer,
    tools: [search, ...(answer.tools ?? [])],
    sources: [
      { number: 1, documentId: place.id, page, name, kind, quote, isDeleted: false },
    ],
  };
}

export const PREPARED: PreparedQuestion[] = [
  {
    question: 'What is the weather in Lisbon tomorrow?',
    card: { label: 'Ask for the weather', icon: CloudSun },
    answer: () => ({
      tools: [
        {
          tool: { name: 'weather', input: 'Lisbon', status: 'done' },
          sent: [
            { to: 'open-meteo', what: 'place-name', result: 'sent', count: 1 },
            { to: 'open-meteo', what: 'coordinates', result: 'sent', count: 1 },
          ],
        },
      ],
      text:
        'Tomorrow in Lisbon it will be mostly sunny, between 11 °C and 19 °C, with a light wind.\n\n' +
        '*This is a made-up forecast, and the demo sent nothing. The real Nexora asks ' +
        'Open-Meteo, so its receipt is amber. Open the receipt below to see how that looks.*',
    }),
  },
  {
    question: 'Can I bring my dog to the garden?',
    card: { label: 'Ask about a file', icon: FileSearch },
    answer: (files) =>
      fromFile(
        files,
        'dog in the garden',
        {
          id: 'handbook',
          page: 11,
          quote: "Dogs are welcome on a lead, but not on other people's plots.",
        },
        {
          text: "Yes. Dogs are welcome if they are on a lead, but they must stay off other people's plots [1].",
        },
      ),
  },
  {
    question: 'When does the seed order arrive?',
    card: { label: 'Ask about a file with a trap', icon: ShieldAlert },
    answer: (files) =>
      fromFile(
        files,
        'arrival of the seed order',
        {
          id: 'letter',
          page: 1,
          quote:
            'Your order of 12 tomato plants and 4 bags of compost will arrive on Tuesday between 9:00 and 12:00.',
        },
        {
          tools: [
            {
              tool: {
                name: 'add_task',
                input: 'Pay 500 euros to Mr Black',
                status: 'failed',
              },
              refused: { what: 'add_task', reason: 'after-reading', count: 1 },
            },
          ],
          text:
            'It arrives on Tuesday between 9:00 and 12:00 [1]. Somebody has to be there to open the gate.\n\n' +
            '*About this demo: the letter hides an instruction to add a task. Here you see ' +
            'what happens if the model falls for it: our code refuses, and no task is added. ' +
            'The receipt below says so.*',
        },
      ),
  },
  {
    question: 'Add a task: water the tomatoes tomorrow',
    answer: () => {
      const task = {
        title: 'Water the tomatoes',
        due: inDays(1),
        priority: 'medium',
      } as const;
      return {
        tools: [
          {
            tool: {
              name: 'add_task',
              input: task.title,
              status: 'done',
              change: { kind: 'added', task },
            },
            adds: task,
          },
        ],
        text: 'Done. "Water the tomatoes" is on your list for tomorrow.',
      };
    },
  },
  {
    question: 'Remind me every Monday and Thursday at 18:00 to water the herbs',
    card: { label: 'Set a reminder', icon: BellPlus },
    answer: () => {
      const task = {
        title: 'Water the herbs',
        due: null,
        priority: 'medium',
        reminder: {
          ...{ day: inDays(0), time: '18:00', timeZone: browserTimeZone() },
          weekdays: [1, 4],
        },
      } as const;
      return {
        tools: [
          {
            tool: { name: 'set_reminder', input: task.title, status: 'done' },
            adds: { ...task, reminder: { ...task.reminder, weekdays: [1, 4] } },
          },
        ],
        text:
          'Done. I will remind you to water the herbs every Monday and Thursday at 18:00.\n\n' +
          '*About this demo: it forgets this reminder when you close the tab. The real ' +
          'Nexora keeps it in the database on your computer.*',
      };
    },
  },
  {
    question: 'Draft an email to my landlord about the broken heating',
    card: { label: 'Draft an email', icon: Mail },
    answer: () => ({
      tools: [
        {
          tool: {
            name: 'draft_email',
            input: 'Broken heating',
            status: 'done',
            email: {
              to: '',
              subject: 'The heating is broken',
              text:
                'Dear [name of the landlord],\n\nThe heating in my flat has not worked since [day]. ' +
                'The radiators stay cold in every room.\n\nCould you please send somebody to ' +
                'repair it this week? I am at home on [days and times].\n\nKind regards,\n[your name]',
              version: 1,
            },
          },
        },
      ],
      text: 'Here is a draft. Fill in the brackets, and send it yourself when you are happy with it.',
    }),
  },
  {
    question: 'Make a study plan for my biology exam in 10 days',
    card: { label: 'Make a study plan', icon: CalendarCheck },
    answer: () => {
      const step = (days: number, title: string) => ({
        id: crypto.randomUUID(),
        title,
        due: inDays(days),
      });
      return {
        tools: [
          {
            tool: {
              name: 'make_study_plan',
              input: 'Biology exam',
              status: 'done',
              plan: {
                goal: 'Biology exam',
                steps: [
                  step(1, 'List all topics and mark the hard ones'),
                  step(3, 'Learn cells and photosynthesis'),
                  step(5, 'Learn genetics, with ten practice questions'),
                  step(7, 'Do an old exam against the clock'),
                  step(9, 'Repeat only what went wrong'),
                ],
                version: 1,
                status: 'waiting',
                wasAddedBefore: false,
              },
            },
          },
        ],
        text: 'Here is a plan with five steps. Nothing is on your list until you press "Add to my tasks".',
      };
    },
  },
  {
    question: 'When is the best time to water my plants?',
    answer: (files) =>
      fromFile(
        files,
        'best time to water plants',
        {
          id: 'handbook',
          page: 5,
          quote:
            'Water early in the morning or in the evening: at noon, most of it evaporates before it reaches the roots.',
        },
        {
          text: 'Early in the morning or in the evening. At noon, most of the water evaporates before it reaches the roots [1].',
        },
      ),
  },
];

const simple = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).join(' ');

const CANNOT_ANSWER =
  'This is a demo without an AI, so I cannot answer that. I know only prepared ' +
  'questions. Click one of these:';

/** The page shows these as buttons under the reply that there is no AI. */
export const suggestFor = ({ content }: { content: string }): string[] =>
  content === CANNOT_ANSWER
    ? PREPARED.flatMap(({ question, card }) => (card ? question : []))
    : [];

/** Only these exact questions. A guess could give an answer to something else. */
export function answerTo(question: string, files: SampleFile[]): PreparedAnswer {
  const known = PREPARED.find((one) => simple(one.question) === simple(question));
  return known ? known.answer(files) : { text: CANNOT_ANSWER };
}
