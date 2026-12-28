import { dayFromNow } from './dates';
import type { Chat, DocumentFile, Memory, Message, Task, Tool } from './types';

// Everything on screen starts here. None of it is real.

const said = (role: Message['role'], content: string): Message => ({
  id: crypto.randomUUID(),
  role,
  content,
  status: 'done',
});

export const ANSWERS = {
  ai: `Artificial intelligence lets computers do things that normally need human thinking, such as understanding language or recognising a face.

Most of today's AI **learns from examples** instead of following fixed rules:

1. **Training.** The model sees a huge number of examples and adjusts itself until its guesses improve.
2. **Patterns.** What it learned is stored as numbers, not as sentences or facts.
3. **Prediction.** When you ask something, it predicts a fitting answer one small piece at a time.

That is also why it can be wrong with confidence: it predicts what sounds right, and it does not check.`,

  code: `Here is a small helper that retries a request when the connection fails.

\`\`\`ts
async function retry<T>(work: () => Promise<T>, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === tries) throw error;
      // Wait a little longer each time: 200 ms, then 400 ms.
      await new Promise((done) => setTimeout(done, 200 * attempt));
    }
  }
}
\`\`\`

Use it like this: \`await retry(() => fetch('/api/v1/me'))\`.

- It gives up after three tries and passes the last error on.
- Do not use it for actions that must happen only once, such as a payment.`,

  documents: `The two documents agree on the main goal and differ on timing.

| | Project brief | Research notes |
| --- | --- | --- |
| Goal | A private assistant | A private assistant |
| First release | March | April |
| Biggest risk | Slow answers | Too little testing |

**What to settle first:** the release month. The brief promises March on page 2, while the notes assume four more weeks of testing.

Sources: Project brief.pdf, page 2 and Research notes.docx, "Timeline"`,

  tasks: `You have four open tasks. I would take them in this order:

1. **Finish the streaming chat.** It is due today, and the design review depends on it.
2. **Prepare the design review.** About 30 minutes, once the chat works.
3. **Practise two interview questions.** Short, and good for a break.

Leave the README until Thursday. Nothing is waiting for it.`,

  other: `This is a design preview, so I can only give prepared answers here. In the real app, your local model writes this reply.

You can still try everything around it:

- **Stop** me while I am writing
- **Edit** your message or ask me to **regenerate**
- **Copy** this answer, or attach a file

Ask me to *explain how AI works* or to *write some code* to see longer answers.`,
};

export const chats: Chat[] = [
  {
    id: 'retry',
    title: 'Retry a failed request',
    when: 'Today',
    messages: [
      said(
        'user',
        'Write a TypeScript helper that retries a request when it fails. Keep it short.',
      ),
      said('assistant', ANSWERS.code),
    ],
  },
  {
    id: 'compare',
    title: 'Compare the brief and my notes',
    when: 'Yesterday',
    messages: [
      said('user', 'Do my project brief and research notes agree with each other?'),
      said('assistant', ANSWERS.documents),
    ],
  },
  {
    id: 'plan',
    title: 'Plan my afternoon',
    when: 'Yesterday',
    messages: [
      said('user', 'What should I work on this afternoon?'),
      said('assistant', ANSWERS.tasks),
    ],
  },
  {
    id: 'basics',
    title: 'How AI works',
    when: 'Last week',
    messages: [
      said('user', 'Explain how artificial intelligence works.'),
      said('assistant', ANSWERS.ai),
    ],
  },
];

export const memories: Memory[] = [
  {
    id: 'm1',
    kind: 'Goal',
    text: 'Preparing for AI engineer interviews',
    source: 'Plan my afternoon',
  },
  {
    id: 'm2',
    kind: 'Preference',
    text: 'Likes short answers with an example',
    source: 'Retry a failed request',
  },
  {
    id: 'm3',
    kind: 'Project',
    text: 'Building Nexora with React, Node.js and Python',
    source: 'Compare the brief and my notes',
  },
  {
    id: 'm4',
    kind: 'Personal',
    text: 'Works best in the evening',
    source: 'Added by you',
  },
  {
    id: 'm5',
    kind: 'Preference',
    text: 'Prefers TypeScript over JavaScript',
    source: 'Retry a failed request',
  },
  {
    id: 'm6',
    kind: 'Goal',
    text: 'Wants to practise two interview questions a day',
    source: 'Plan my afternoon',
  },
];

/** What the assistant is holding on to for the open conversation only. */
export const temporaryContext: Memory[] = [
  {
    id: 't1',
    kind: 'Project',
    text: 'The helper should retry three times',
    source: 'Retry a failed request',
  },
  {
    id: 't2',
    kind: 'Preference',
    text: 'Wants comments in the code',
    source: 'Retry a failed request',
  },
];

export const documents: DocumentFile[] = [
  {
    id: 'd1',
    name: 'Project brief.pdf',
    type: 'PDF',
    sizeKb: 842,
    pages: 12,
    status: 'ready',
    progress: 100,
  },
  {
    id: 'd2',
    name: 'Research notes.docx',
    type: 'DOCX',
    sizeKb: 156,
    status: 'ready',
    progress: 100,
  },
  {
    id: 'd3',
    name: 'Meeting transcript.txt',
    type: 'TXT',
    sizeKb: 38,
    status: 'indexing',
    progress: 64,
  },
  {
    id: 'd4',
    name: 'Scanned contract.pdf',
    type: 'PDF',
    sizeKb: 2310,
    pages: 8,
    status: 'failed',
    progress: 0,
  },
];

export const tasks: Task[] = [
  {
    id: 'k1',
    title: 'Finish the streaming chat',
    priority: 'High',
    due: dayFromNow(0),
    done: false,
  },
  {
    id: 'k2',
    title: 'Prepare the design review',
    priority: 'High',
    due: dayFromNow(1),
    done: false,
  },
  {
    id: 'k3',
    title: 'Practise two interview questions',
    priority: 'Medium',
    due: dayFromNow(1),
    done: false,
  },
  {
    id: 'k4',
    title: 'Update the README',
    priority: 'Low',
    due: dayFromNow(3),
    done: false,
  },
  {
    id: 'k5',
    title: 'Fix the logout check',
    priority: 'High',
    due: dayFromNow(-1),
    done: true,
  },
];

export const taskSuggestions = [
  'Test the chat with a slow connection',
  'Write down three questions for the design review',
  'Back up the project folder',
];

export const tools: Tool[] = [
  {
    id: 'calculator',
    name: 'Calculator',
    description: 'Exact arithmetic instead of guessing',
    enabled: true,
    asksFirst: false,
  },
  {
    id: 'documents',
    name: 'Document search',
    description: 'Finds passages in your files and names the page',
    enabled: true,
    asksFirst: false,
  },
  {
    id: 'tasks',
    name: 'Tasks',
    description: 'Adds, updates and completes tasks',
    enabled: true,
    asksFirst: false,
  },
  {
    id: 'weather',
    name: 'Weather',
    description: 'Looks up the forecast for a place you name',
    enabled: true,
    asksFirst: false,
  },
  {
    id: 'calendar',
    name: 'Calendar',
    description: 'Reads your calendar and suggests changes',
    enabled: false,
    asksFirst: true,
  },
  {
    id: 'web',
    name: 'Web search',
    description: 'Searches the internet and links its sources',
    enabled: false,
    asksFirst: true,
  },
];

export const messagesPerDay = [6, 11, 9, 14, 4, 2, 12, 18, 15, 21, 17, 8, 13, 24];
export const toolUse = [
  { name: 'Document search', uses: 38 },
  { name: 'Tasks', uses: 27 },
  { name: 'Calculator', uses: 14 },
  { name: 'Weather', uses: 9 },
];

export const voiceTurns = [
  {
    question: 'Hey, explain how artificial intelligence works.',
    answer:
      'Sure. Artificial intelligence is a technology that enables computers to perform tasks that normally require human intelligence. It learns patterns from many examples, then uses them to answer something new.',
  },
  {
    question: 'Can you give me an everyday example?',
    answer:
      'Think of a spam filter. It has seen millions of emails, so it recognises the patterns of junk mail, even in a message that nobody has ever seen before.',
  },
  {
    question: 'What should I learn first?',
    answer:
      'Start with Python and a little statistics. Then build something small that you would really use. You will learn more from one finished project than from ten courses.',
  },
];
