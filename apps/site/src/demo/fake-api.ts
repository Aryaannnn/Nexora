import type {
  AddMemory,
  AddTask,
  AnswerEvent,
  AnswerPlan,
  AnswerReminder,
  ChangeMemory,
  ChangeTask,
  DueReminders,
  EditPlan,
  EmailDraft,
  Memory,
  MemorySettings,
  Reminder,
  Message,
  SendMessage,
  Task,
} from '@assistant/contracts';
import { findSecret } from '../../../api/src/modules/memories/secrets';
import {
  doneForNow,
  ringNow,
  seenAt,
  startReminder,
  tenMinutesLater,
  tomorrow,
  type Schedule,
} from '../../../api/src/modules/reminders/schedule';
import { searchFiles } from './files';
import { answerTo } from './prepared';
import {
  filesOf,
  load,
  save,
  type DemoChat,
  type DemoData,
  type DemoTask,
} from './store';
import { messageFrom, sampleReceipt, toolAt, type Progress } from './writer';

const BASE = '/api/v1';
const json = (body: unknown, status = 200) => Response.json(body, { status });
const done = () => new Response(null, { status: 204 });
const problem = (status: number, code: string, message: string) =>
  json({ code, message, requestId: 'demo' }, status);
const isOver = () =>
  problem(400, 'REMINDER_TIME', 'Choose a time that is still to come.');
const reminderOf = ({ day, time, timeZone, weekdays }: Schedule): Reminder => ({
  ...{ day, time, timeZone, weekdays },
});
function toTask({ schedule, ...task }: DemoTask): Task {
  if (!schedule) return task;
  const remindsAt = schedule.wakeAt?.toISOString();
  return { ...task, reminder: reminderOf(schedule), ...(remindsAt && { remindsAt }) };
}
const missing = () => problem(404, 'NOT_FOUND', 'This is not there (any more).');
const isOld = () =>
  problem(409, 'CARD_CHANGED', 'This card has changed meanwhile. Look at it again.');

/**
 * Takes the place of our API, inside the page. It has the same addresses and the same
 * data shapes, so the screens are the real ones. Nothing here sends a request, and
 * there is no AI: the answers are in prepared.ts.
 */
export function createFakeApi(pace = 1) {
  const data = load();
  const stops = new Map<string, () => void>();
  const wait = (ms: number) => new Promise<void>((end) => setTimeout(end, ms * pace));

  /** The only thing that may be asked for. Everything else is refused. */
  async function answer(path: string, method: string, body: unknown): Promise<Response> {
    const [area, id, ...rest] = path
      .split('?')[0]!
      .split('/')
      .slice(1)
      .map(decodeURIComponent);
    if (area === 'conversations') return chats(method, id, rest, body);
    if (area === 'reminders') return reminders(id, body);
    if (area === 'tasks') return tasks(method, id, body);
    if (area === 'memories') return memories(method, id, body);
    if (area === 'documents') return documents(method, id, rest, path, body);
    return missing();
  }

  function chats(method: string, id: string | undefined, rest: string[], body: unknown) {
    if (id === undefined) {
      if (method === 'POST') return json(withoutMessages(addChat(data)), 201);
      const newest = data.chats.toSorted((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
      return json(newest.map(withoutMessages));
    }
    if (id === 'latest-receipt') return json(latestReceipt(data));

    const chat = data.chats.find((one) => one.id === id);
    if (!chat) return missing();
    const [part, messageId, action, ...card] = rest;
    if (part === 'stop') {
      stops.get(id)?.();
      return done();
    }
    if (part === 'messages') {
      if (method === 'GET') return json(chat.messages);
      if (action === 'cards') return changeCard(chat, messageId!, card, body);
      if (chat.isAnswering)
        return problem(409, 'BUSY', 'This chat is still being answered.');
      return ask(chat, messageId, action, body as SendMessage);
    }
    if (method === 'DELETE') {
      stops.get(id)?.();
      data.chats = data.chats.filter((one) => one !== chat);
      return done();
    }
    if (method === 'PATCH') chat.title = (body as { title: string }).title.trim();
    return json(withoutMessages(chat));
  }

  function ask(
    chat: DemoChat,
    messageId: string | undefined,
    action: string | undefined,
    body: SendMessage,
  ) {
    const index = chat.messages.findIndex((one) => one.id === (messageId ?? body.id));
    if (action === 'regenerate') {
      const question = chat.messages[index - 1];
      return question ? write(chat, question, chat.messages[index]) : missing();
    }
    if (action === 'edit') {
      const question = chat.messages[index];
      if (!question) return missing();
      question.content = body.content;
      delete question.receipt;
      chat.messages = chat.messages.slice(0, index + 1);
      return write(chat, question);
    }
    const saved = chat.messages[index]; // "Try again" sends the same ID.
    if (saved) return write(chat, saved);
    const question: Message = {
      ...{ id: body.id, role: 'user', content: body.content },
      ...{ createdAt: now(), isCutOff: false, isStopped: false, tools: [], sources: [] },
      ...(body.documents && { documents: body.documents }),
    };
    if (chat.messages.length === 0) chat.title = shorten(body.content);
    chat.messages.push(question);
    return write(chat, question);
  }

  /** Sends the prepared answer piece by piece, at the speed of someone typing fast. */
  function write(chat: DemoChat, question: Message, old?: Message): Response {
    const prepared = answerTo(question.content, filesOf(data));
    const progress: Progress = { text: '', tools: [], sources: [] };
    const startedAt = Date.now();
    let isStopped = false;
    let stop = () => {};
    const stopping = new Promise<void>((end) => {
      stop = () => {
        isStopped = true;
        end();
      };
    });
    const pause = (ms: number) => Promise.race([wait(ms), stopping]);
    stops.set(chat.id, stop);
    chat.isAnswering = true;
    chat.updatedAt = now();

    async function* events(): AsyncGenerator<AnswerEvent> {
      yield { type: 'started' };
      await pause(700);
      for (const one of prepared.tools ?? []) {
        if (isStopped) return;
        const index = progress.tools.push({ prepared: one, isDone: false }) - 1;
        yield { type: 'tool', tool: toolAt(progress, index) };
        await pause(1100);
        if (isStopped) return;
        if (one.adds) one.tool = { ...one.tool, ...addOnce(question.id, one.adds) };
        progress.tools[index]!.isDone = true;
        yield { type: 'tool', tool: toolAt(progress, index) };
        await pause(500);
      }
      for (const source of prepared.sources ?? []) {
        if (isStopped) return;
        progress.sources.push(source);
        yield { type: 'source', source };
      }
      for (const text of prepared.text.match(/\s*\S+\s*/g) ?? []) {
        if (isStopped) return;
        progress.text += text;
        yield { type: 'text', text };
        await pause(35);
      }
    }

    /** Saves what there is, like the real API after "Stop". */
    function finish(): AnswerEvent {
      const outcome = isStopped ? 'stopped' : 'done';
      // Later than the question, also on a very fast computer.
      const createdAt = now(question.createdAt);
      const facts = { createdAt, durationMs: Date.now() - startedAt };
      stops.delete(chat.id);
      chat.isAnswering = false;
      chat.updatedAt = createdAt;
      if (!progress.text && progress.tools.length === 0) {
        question.receipt = sampleReceipt(progress, outcome, {
          finishedAt: createdAt,
          durationMs: facts.durationMs,
        });
        const message = 'You stopped this answer before it began.';
        return { type: 'failed', code: 'STOPPED', message };
      }
      const message = messageFrom(
        old?.id ?? crypto.randomUUID(),
        progress,
        outcome,
        facts,
      );
      if (old)
        chat.messages = chat.messages.map((one) => (one.id === old.id ? message : one));
      else chat.messages.push(message);
      return { type: 'done', message };
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: AnswerEvent) =>
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        for await (const event of events()) send(event);
        const last = finish();
        save(data);
        send(last);
        controller.close();
      },
    });
    return new Response(stream);
  }

  /** The ID of the question becomes the ID of the task, so a new answer adds no second one. */
  function addOnce(questionId: string, asked: Omit<Task, 'id' | 'isDone'>) {
    const { title, due, priority } = asked;
    const schedule = asked.reminder && startReminder(asked.reminder, new Date());
    const task = { title, due, priority, ...(schedule && { schedule }) };
    const isThere = data.tasks.some(({ id }) => id === questionId);
    if (!isThere) data.tasks.push({ id: questionId, ...task, isDone: false });
    const kind = schedule
      ? isThere
        ? ('reminder-already-set' as const)
        : ('reminder-set' as const)
      : isThere
        ? ('already-added' as const)
        : ('added' as const);
    const reminder = schedule && reminderOf(schedule);
    return {
      change: { kind, task: { title, due, priority, ...(reminder && { reminder }) } },
    };
  }

  function changeCard(chat: DemoChat, messageId: string, card: string[], body: unknown) {
    const message = chat.messages.find(({ id }) => id === messageId);
    const tool = message?.tools.find(({ id }) => id === Number(card[0]));
    if (tool?.email) {
      const draft = body as EmailDraft;
      if (draft.version !== tool.email.version) return isOld();
      tool.email = { ...draft, version: draft.version + 1 };
      return json(message);
    }
    if (!tool?.plan) return missing();
    const { version } = body as { version: number };
    if (version !== tool.plan.version || tool.plan.status !== 'waiting') return isOld();
    if (card[2] === 'answer') {
      const isAdding = (body as AnswerPlan).choice === 'add';
      tool.plan.status = isAdding ? 'added' : 'declined';
      if (isAdding) {
        const added = tool.plan.steps.map((step) => ({
          ...step,
          priority: 'medium' as const,
          isDone: false,
        }));
        data.tasks.push(...added);
      }
    } else {
      tool.plan.steps = (body as EditPlan).steps;
      tool.plan.version = version + 1;
    }
    return json(message);
  }

  function tasks(method: string, id: string | undefined, body: unknown) {
    if (method === 'GET') return json(data.tasks.map(toTask));
    if (method === 'POST') {
      const { title, due, priority, reminder } = body as AddTask;
      const schedule = reminder && startReminder(reminder, new Date());
      if (reminder && !schedule) return isOver();
      const task: DemoTask = {
        ...{ id: crypto.randomUUID(), title: title.trim(), due: due ?? null },
        ...{ priority: priority ?? 'medium', isDone: false },
        ...(schedule && { schedule }),
      };
      data.tasks.push(task);
      return json(toTask(task), 201);
    }
    const task = data.tasks.find((one) => one.id === id);
    if (!task) return missing();
    if (method === 'PATCH') {
      const { reminder, ...change } = body as ChangeTask;
      const schedule = reminder && startReminder(reminder, new Date());
      if (reminder && !schedule) return isOver();
      if (reminder !== undefined || change.isDone !== undefined) delete task.schedule;
      return json(toTask(Object.assign(task, change, schedule && { schedule })));
    }
    data.tasks = data.tasks.filter((one) => one !== task);
    return done();
  }

  /** The same steps as in our API, but in this page. */
  function reminders(ringId: string | undefined, body: unknown) {
    const moment = new Date();
    for (const task of data.tasks) {
      const { schedule } = task;
      if (!schedule) continue;
      if (schedule.wakeAt && schedule.wakeAt <= moment)
        task.schedule = seenAt(ringNow(schedule, moment), moment);
      if (!schedule.ring || schedule.ring.id !== ringId) continue;
      const { action } = body as AnswerReminder;
      if (action === 'later') task.schedule = tenMinutesLater(schedule, moment);
      if (action === 'tomorrow') task.schedule = tomorrow(schedule, moment);
      if (action === 'done') {
        if (schedule.weekdays.length > 0) task.schedule = doneForNow(schedule);
        else {
          task.isDone = true;
          delete task.schedule;
        }
      }
    }
    const due = data.tasks.flatMap(({ title, schedule }) => {
      if (!schedule?.ring) return [];
      const { id, at, times, isMissed } = schedule.ring;
      const isRepeating = schedule.weekdays.length > 0;
      return {
        id,
        title,
        at: at.toISOString(),
        times,
        isMissed: !!isMissed,
        isRepeating,
      };
    });
    const next = data.tasks.flatMap(({ schedule }) => schedule?.wakeAt ?? []);
    const nextAt = next.sort((a, b) => a.getTime() - b.getTime())[0];
    return json({ due, nextAt: nextAt?.toISOString() ?? null } satisfies DueReminders);
  }

  function memories(method: string, id: string | undefined, body: unknown) {
    if (id === 'settings') {
      if (method === 'PATCH') data.isMemoryOn = (body as MemorySettings).isOn;
      return json({ isOn: data.isMemoryOn } satisfies MemorySettings);
    }
    if (method === 'GET') return json(data.memories);
    if (method === 'DELETE' || id === 'delete-all') {
      data.memories = data.memories.filter((one) => id !== 'delete-all' && one.id !== id);
      return done();
    }
    // The same rules as in our API.
    if (!data.isMemoryOn) {
      const message = 'Memory is off. Turn it on to change this.';
      return problem(409, 'MEMORY_OFF', message);
    }
    const { text } = body as ChangeMemory;
    const secret = text && findSecret(text);
    if (secret) {
      const message = `This looks like it contains ${secret}, so it was not saved.`;
      return problem(400, 'LOOKS_LIKE_A_SECRET', message);
    }
    if (id === undefined) {
      const memory: Memory = {
        ...{ id: crypto.randomUUID(), ...(body as AddMemory) },
        ...{ isPaused: false, createdAt: now(), changedAt: null },
      };
      data.memories.unshift(memory);
      return json(memory, 201);
    }
    const memory = data.memories.find((one) => one.id === id);
    if (!memory) return missing();
    Object.assign(memory, body, text !== undefined && { changedAt: now() });
    return json(memory);
  }

  function documents(
    method: string,
    id: string | undefined,
    [part]: string[],
    path: string,
    body: unknown,
  ) {
    const files = filesOf(data);
    const createdAt = data.chats[0]?.createdAt ?? now();
    if (id === undefined) {
      if (method === 'POST') {
        return problem(403, 'DEMO', 'Adding files is switched off in this demo.');
      }
      return json(files.map(({ document }) => ({ ...document, createdAt })));
    }
    if (id === 'progress' || id === 'search') {
      const search = { problem: null, model: 'embeddinggemma' };
      if (id === 'progress') {
        return json({
          ...{ ...search, isPaused: false, isQueueWorking: true },
          documents: [],
        });
      }
      const { question } = body as { question: string };
      return json({ ...search, results: searchFiles(files, question) });
    }
    const file = files.find(({ document }) => document.id === id);
    if (!file) return missing();
    if (method === 'DELETE') {
      data.deletedFiles.push(id);
      forgetQuotes(data, id);
      return done();
    }
    if (part !== 'text') return json({ ...file.document, createdAt });
    const first = Number(new URLSearchParams(path.split('?')[1]).get('first')) || 1;
    const pages = file.pages.map((text, index) => ({ number: index + 1, text }));
    return json({ total: pages.length, pages: pages.slice(first - 1, first + 19) });
  }

  /** Has the shape of `fetch`, and takes its place. */
  return async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const address = input instanceof Request ? input.url : String(input);
    if (!address.startsWith(`${BASE}/`)) throw new TypeError('The demo sends nothing.');
    const body =
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    await wait(60);
    const response = await answer(address.slice(BASE.length), init.method ?? 'GET', body);
    if (init.method && init.method !== 'GET') save(data);
    return response;
  };
}

const now = (after = '') => {
  const moment = new Date().toISOString();
  return moment > after ? moment : new Date(Date.parse(after) + 1).toISOString();
};

const shorten = (text: string) =>
  text.length > 60 ? `${text.slice(0, 60).trimEnd()}…` : text;

function withoutMessages(chat: DemoChat) {
  const { id, title, createdAt, updatedAt, isAnswering } = chat;
  return { id, title, createdAt, updatedAt, isAnswering };
}

function addChat(data: DemoData): DemoChat {
  const createdAt = now();
  const chat: DemoChat = {
    ...{ id: crypto.randomUUID(), title: 'New chat', createdAt, updatedAt: createdAt },
    ...{ isAnswering: false, messages: [] },
  };
  data.chats.push(chat);
  return chat;
}

function latestReceipt({ chats }: DemoData) {
  const all = chats.flatMap(({ messages }) =>
    messages.flatMap(({ receipt }) => receipt ?? []),
  );
  return all.sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0] ?? null;
}

/** Deleting a file also removes what saved answers quote from it. */
function forgetQuotes({ chats }: DemoData, documentId: string): void {
  for (const source of chats.flatMap(({ messages }) =>
    messages.flatMap((one) => one.sources),
  )) {
    if (source.documentId === documentId)
      Object.assign(source, { quote: null, isDeleted: true });
  }
}
