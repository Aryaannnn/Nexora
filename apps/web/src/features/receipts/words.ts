import type {
  ChangedTasks,
  Receipt,
  RefusedStep,
  SentData,
  UsedTool,
} from '@assistant/contracts';

const TOOLS: Record<UsedTool['name'], string> = {
  calculate: 'Calculator',
  current_time: 'Date and time',
  weather: 'Weather',
  list_tasks: 'Reading your tasks',
  add_task: 'Adding a task',
  complete_task: 'Completing a task',
  set_reminder: 'Setting a reminder',
  draft_email: 'Email draft',
  make_study_plan: 'Study plan',
  search_documents: 'Search in your documents',
  suggest_memory: 'Suggesting a memory',
};
const SERVICES: Record<SentData['to'], string> = {
  'open-meteo': 'Open-Meteo',
  'ollama-cloud': 'the cloud of Ollama',
};
const DATA: Record<SentData['what'], string> = {
  'place-name': 'The name of a place',
  coordinates: 'The coordinates of a place',
  chat: 'This chat',
};
const TRIED: Record<RefusedStep['what'], string> = {
  add_task: 'add a task',
  complete_task: 'complete a task',
  set_reminder: 'set a reminder',
  weather: 'look up the weather',
  request: 'contact an address that is not allowed',
  suggest_memory: 'suggest a memory',
};
const WHEN: Record<RefusedStep['reason'], string> = {
  'after-reading': ' after reading a file',
  limit: ', but a limit was reached',
  address: '',
};
const CHANGES: Record<ChangedTasks['kind'], [what: string, change: string]> = {
  added: ['task', 'added'],
  updated: ['task', 'updated'],
  completed: ['task', 'completed'],
  'reminder-set': ['reminder', 'set'],
  'reminder-changed': ['reminder', 'changed'],
};

const times = (count: number) => (count > 1 ? ` (${count} times)` : '');

/** Only what we know, never who or what caused it. */
export const describeRefused = ({ what, reason, count }: RefusedStep) =>
  `Nexora tried to ${TRIED[what]}${WHEN[reason]}${times(count)}. Refused.`;

export const describeSent = ({ to, what, result, count }: SentData) =>
  result === 'sent'
    ? `${DATA[what]} went to ${SERVICES[to]}${times(count)}.`
    : `${DATA[what]} was not sent${times(count)}: there was no connection to ${SERVICES[to]}.`;

export const describeTool = ({ name, count }: UsedTool) => TOOLS[name] + times(count);

/** "Given", because nobody can see whether the model used them. */
export const describeMemories = (count: number) =>
  count === 0
    ? 'No memories were given to the model.'
    : `${count} ${count === 1 ? 'memory was' : 'memories were'} given to the model.`;

export function describeChange({ kind, count }: ChangedTasks): string {
  const [what, change] = CHANGES[kind];
  return `${count} ${what}${count === 1 ? '' : 's'} ${change}.`;
}

export function describeSteps({ modelCalls, tools }: Receipt): string {
  if (modelCalls === null) return 'Not known';
  const used = tools.reduce((sum, { count }) => sum + count, 0);
  const calls = `${modelCalls} ${modelCalls === 1 ? 'call' : 'calls'} to the model`;
  return `${modelCalls + used}: ${calls}, ${used} ${used === 1 ? 'tool' : 'tools'}`;
}

export function describeTime(durationMs: number): string {
  if (durationMs < 1000) return 'Less than a second';
  const seconds = Math.round(durationMs / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export const OUTCOMES: Record<Receipt['outcome'], string> = {
  done: 'Finished',
  stopped: 'Stopped',
  failed: 'Failed',
};

export const CANNOT_PROVE = [
  'What other programs do: your browser, Windows, Docker, or Ollama itself, for example when it looks for an update.',
  'Whether the model used the memories that it was given.',
  'What Open-Meteo does with a place name. It also sees your internet address.',
  'What happened outside this answer, such as reading a new file, a plan that you add to your tasks, or a memory that you save later.',
  'The way to your screen. If you use Nexora on your phone, the chat travels from this PC to the phone.',
  'That the answer is right.',
];
