import type { Message, StudyPlan, Task, ToolUse } from '@assistant/contracts';
import reminderSchema from '@assistant/contracts/schemas/reminder.schema.json' with { type: 'json' };
import memoryCardSchema from '@assistant/contracts/schemas/memory-card.schema.json' with { type: 'json' };
import emailSchema from '@assistant/contracts/schemas/email-draft.schema.json' with { type: 'json' };
import planSchema from '@assistant/contracts/schemas/study-plan.schema.json' with { type: 'json' };
import toolUseSchema from '@assistant/contracts/schemas/tool-use.schema.json' with { type: 'json' };
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Express } from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiTool } from '../src/modules/cards/cards.js';
import { createCardsService } from '../src/modules/cards/cards.service.js';
import { createPlans } from '../src/modules/cards/plans.js';
import { createChatService, type AskAi } from '../src/modules/chat/chat.service.js';
import { createConversationsRepository } from '../src/modules/chat/conversations.repository.js';
import { createMessagesRepository } from '../src/modules/chat/messages.repository.js';
import { createTaskPasses } from '../src/modules/tasks/task-pass.js';
import { createTaskTools } from '../src/modules/tasks/task-tools.js';
import {
  createTasksRepository,
  type TasksRepository,
} from '../src/modules/tasks/tasks.repository.js';
import { createTasksService } from '../src/modules/tasks/tasks.service.js';
import { AppError } from '../src/shared/app-error.js';
import { todayIn } from '../src/shared/time-zone.js';
import {
  ada,
  createClient,
  eventsOf,
  eve,
  remoteControlledAi,
  says,
  timeZone,
  tokenIsUserId,
} from './chat-helpers.js';
import { buildApp, noLibrary, noRecord, noMemories, noMemory } from './helpers.js';
import { connectTestDatabase } from './test-database.js';

const isToolUse = new Ajv2020({
  allowUnionTypes: true,
  formats: { uuid: /^[0-9a-f-]{36}$/ },
  schemas: {
    'reminder.schema.json': reminderSchema,
    'memory-card.schema.json': memoryCardSchema,
    'email-draft.schema.json': emailSchema,
    'study-plan.schema.json': planSchema,
  },
}).compile(toolUseSchema);

let database: Awaited<ReturnType<typeof connectTestDatabase>>;
let tasks: TasksRepository;
let app: Express;
const askAi = vi.fn<AskAi>();
const { as, send, newChat, ask, messagesIn } = createClient(() => app);

beforeAll(async () => {
  database = await connectTestDatabase('cards');
  tasks = createTasksRepository(database.db);
});
beforeEach(async () => {
  await database.clear();
  vi.restoreAllMocks();
  askAi.mockReset();
  restart();
});
afterAll(() => database?.close());

/** Builds everything again, as after a restart of the computer. */
function restart() {
  const conversations = createConversationsRepository(database.db);
  const messages = createMessagesRepository(database.db);
  const plans = createPlans(messages, tasks);
  const taskTools = createTaskTools(tasks, createTaskPasses('x'.repeat(40)));
  app = buildApp({
    auth: tokenIsUserId,
    chat: createChatService(
      conversations,
      messages,
      askAi,
      taskTools,
      plans,
      noLibrary,
      noRecord,
      noMemory,
    ),
    cards: createCardsService(conversations, messages, tasks, plans, noMemories),
    tasks: createTasksService(tasks, plans),
    taskTools,
  });
}

const today = todayIn(timeZone);
const inDays = (days: number) =>
  new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);

const email = { to: '', subject: 'Heating', text: 'Hi [name], the heating is broken.' };
const draftTool = (more: object = {}): AiTool => ({
  ...{ id: 1, name: 'draft_email', input: 'Heating', status: 'done' },
  email: { ...email, ...more },
});
const planTool = (...days: number[]): AiTool => ({
  ...{ id: 1, name: 'make_study_plan', input: 'Learn chess', status: 'done' },
  plan: {
    goal: 'Learn chess',
    steps: (days.length > 0 ? days : [0, 1, 2]).map((day) => ({
      title: `Step ${day}`,
      due: inDays(day),
    })) as [{ title: string; due: string }],
  },
});
const unfinished: AiTool = { id: 1, name: 'unfinished', input: '', status: 'failed' };
/** An AI that shows this card and then writes a sentence. */
const shows =
  (tool: AiTool, text = 'Here it is.'): AskAi =>
  async (_turns, { onTool, onText }) => {
    onTool(tool);
    if (text) onText(text);
    return { isCutOff: false };
  };

async function chatWith(tool: AiTool, question = 'Please make one') {
  const chat = await newChat();
  askAi.mockImplementationOnce(shows(tool));
  const answer = await ask(chat, question);
  return { chat, answer, card: `/${chat}/messages/${answer.id}/cards/1` };
}
const planIn = (message: Message | undefined) => message?.tools[0]?.plan as StudyPlan;
const press = (card: string, choice: string, version = 1, user = ada) =>
  as(user, 'post', `${card}/plan/answer`).send({ choice, version, timeZone });
const tasksOf = async (user = ada) =>
  (
    await request(app)
      .get('/api/v1/tasks')
      .set('authorization', `Bearer ${user}`)
      .expect(200)
  ).body as Task[];

describe('an email draft', () => {
  it('is saved with the answer, and so are the edits', async () => {
    const { chat, answer, card } = await chatWith(draftTool());
    expect(answer.tools[0]?.email).toEqual({ ...email, version: 1 });
    expect(isToolUse(answer.tools[0])).toBe(true);

    const edited = { to: 'ravi@example.com', subject: ' No\nheat ', text: 'Hi Ravi' };
    const response = await as(ada, 'patch', `${card}/email`).send({
      ...edited,
      version: 1,
    });
    expect(response.status).toBe(200);
    const saved = { ...edited, subject: 'No heat', version: 2 };
    expect((await messagesIn(chat))[1]?.tools[0]?.email).toEqual(saved);
    expect(response.body.tools[0].email).toEqual(saved);
  });

  it('keeps an address only if the person wrote it', async () => {
    const wanted = draftTool({ to: 'Ravi@example.com' });
    const invented = await chatWith(wanted, 'Write to Ravi');
    expect(invented.answer.tools[0]?.email?.to).toBe('');
    const written = await chatWith(wanted, 'Write to ravi@example.com.');
    expect(written.answer.tools[0]?.email?.to).toBe('Ravi@example.com');
  });

  it.each([
    [{ to: 'not an address' }, 'Write one email address, or leave it empty.'],
    [{ to: 'a@b.co?bcc=eve@b.co' }, 'Write one email address, or leave it empty.'],
    [{ text: '  ' }, 'Write the text of the email.'],
    [{ text: 'x'.repeat(4001) }, 'Use a text with at most 4000 characters.'],
  ])('refuses the edit %j', async (wrong, message) => {
    const { card } = await chatWith(draftTool());
    const response = await as(ada, 'patch', `${card}/email`).send({
      ...{ ...email, version: 1 },
      ...wrong,
    });
    expect(response.status).toBe(400);
    expect(response.body.message).toBe(message);
  });

  it('gives the model the edited text for the next question', async () => {
    const { chat, card } = await chatWith(draftTool());
    await as(ada, 'patch', `${card}/email`).send({ ...email, text: 'Mine', version: 1 });
    askAi.mockImplementationOnce(says('Ok'));
    await ask(chat, 'Make it shorter');
    const told = askAi.mock.lastCall?.[0][1]?.content;
    expect(told).toContain('Here it is.');
    expect(told).toContain('Mine');
    expect(told).not.toContain('the heating is broken');
  });

  it('can never be sent: there is no address and no package for it', async () => {
    const { card } = await chatWith(draftTool({ to: '' }));
    for (const path of ['/email/send', '/send', '/email/answer']) {
      await as(ada, 'post', `${card}${path}`).send({}).expect(404);
    }
    await as(ada, 'post', `${card}/email`).send(email).expect(404);
    const { dependencies } = JSON.parse(await readFile('package.json', 'utf8')) as {
      dependencies: object;
    };
    expect(Object.keys(dependencies).join(' ')).not.toMatch(/mail|smtp|sendgrid|ses/i);
  });
});

describe('a study plan', () => {
  it('is only a preview until the person says yes', async () => {
    const { answer, card } = await chatWith(planTool());
    expect(planIn(answer)).toMatchObject({ status: 'waiting', wasAddedBefore: false });
    expect(isToolUse(answer.tools[0])).toBe(true);
    expect(await tasksOf()).toEqual([]);

    const { body } = await press(card, 'add').expect(200);
    expect(planIn(body)).toMatchObject({ status: 'added' });
    expect(await tasksOf()).toEqual(
      planIn(answer).steps.map((step) => ({
        ...step,
        priority: 'medium',
        isDone: false,
      })),
    );
  });

  it('adds nothing after "No thanks", and remembers the choice', async () => {
    const { chat, card } = await chatWith(planTool());
    await press(card, 'decline').expect(200);
    await press(card, 'decline').expect(200);
    expect((await press(card, 'add').expect(409)).body.code).toBe('PLAN_ANSWERED');
    expect(planIn((await messagesIn(chat))[1]).status).toBe('declined');
    expect(await tasksOf()).toEqual([]);
  });

  it('adds the tasks once, however often the button is pressed', async () => {
    const { card } = await chatWith(planTool());
    const clicks = await Promise.all([1, 2, 3, 4].map(() => press(card, 'add')));
    expect(clicks.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    await press(card, 'add').expect(200);
    expect(await tasksOf()).toHaveLength(3);
    expect((await press(card, 'decline').expect(409)).body.code).toBe('PLAN_ANSWERED');
  });

  it('gives one result when yes and no arrive together', async () => {
    const { chat, card } = await chatWith(planTool());
    const both = await Promise.all([press(card, 'add'), press(card, 'decline')]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { status } = planIn((await messagesIn(chat))[1]);
    expect(await tasksOf()).toHaveLength(status === 'added' ? 3 : 0);
  });

  it('does not bring back a task that was deleted later', async () => {
    const { card } = await chatWith(planTool());
    await press(card, 'add').expect(200);
    await tasks.delete(ada, (await tasksOf())[0]!.id);
    await press(card, 'add').expect(200);
    restart();
    expect(await tasksOf()).toHaveLength(2);
  });

  it('adds all steps, even if the computer stops halfway', async () => {
    const { chat, answer, card } = await chatWith(planTool());
    const { steps } = planIn(answer);
    vi.spyOn(tasks, 'addPlan').mockImplementationOnce(async (user, all, question) => {
      vi.restoreAllMocks();
      await tasks.addPlan(user, all.slice(0, 1), question);
      throw new Error('the power went out');
    });
    await press(card, 'add').expect(500);
    restart();
    expect(await tasksOf()).toHaveLength(steps.length); // Never one of three.
    expect(planIn((await messagesIn(chat))[1]).status).toBe('added');
  });

  it('can be edited: other titles, other dates, fewer steps', async () => {
    const { answer, card } = await chatWith(planTool());
    const [first, second] = planIn(answer).steps as [StudyPlan['steps'][0], Task];
    const steps = [
      { ...first, title: 'Last', due: inDays(9) },
      { id: second.id, title: second.title, due: inDays(3) },
    ];
    const edit = (body: object) => as(ada, 'patch', `${card}/plan`).send(body);
    const { body } = await edit({ version: 1, steps }).expect(200);
    expect(planIn(body)).toMatchObject({
      ...{ version: 2, status: 'waiting' },
      steps: [{ id: second.id }, { title: 'Last' }],
    });

    // Another tab still shows the old plan. It must not add what nobody sees there.
    expect((await press(card, 'add', 1).expect(409)).body.code).toBe('CARD_CHANGED');
    expect((await edit({ version: 1, steps }).expect(409)).body.code).toBe(
      'CARD_CHANGED',
    );
    await press(card, 'add', 2).expect(200);
    expect((await tasksOf()).map(({ title }) => title)).toEqual(['Step 1', 'Last']);
    expect((await edit({ version: 2, steps }).expect(409)).body.code).toBe(
      'PLAN_ANSWERED',
    );
  });

  it('refuses steps that were not in the plan, twice the same, or none', async () => {
    const { answer, card } = await chatWith(planTool());
    const [step] = planIn(answer).steps;
    const edit = (steps: object[]) =>
      as(ada, 'patch', `${card}/plan`).send({ version: 1, steps });
    await edit([{ ...step, id: randomUUID() }]).expect(409);
    await edit([step, step]).expect(409);
    await edit([]).expect(400);
    await edit([{ ...step, due: '2027-02-30' }]).expect(400);
    await edit([{ ...step, title: ' ' }]).expect(400);
  });

  it('refuses dates in the past, by the clock of the browser', async () => {
    const { chat, card } = await chatWith(planTool(-1, 1));
    const { body } = await press(card, 'add').expect(400);
    expect(body.code).toBe('DATE_IN_THE_PAST');
    expect(planIn((await messagesIn(chat))[1]).status).toBe('waiting');
    expect(await tasksOf()).toEqual([]);

    const midnight = new Date('2026-12-28T18:30:00Z');
    expect(todayIn('Asia/Kolkata', midnight)).toBe('2026-12-29');
    expect(todayIn('Asia/Kolkata', new Date(midnight.getTime() - 1))).toBe('2026-12-28');
    expect(todayIn('America/New_York', midnight)).toBe('2026-12-28');
  });

  it('refuses a plan that does not fit on the list', async () => {
    const { card } = await chatWith(planTool());
    vi.spyOn(tasks, 'countOpen').mockResolvedValueOnce(498);
    expect((await press(card, 'add').expect(409)).body.code).toBe('TOO_MANY_TASKS');
    expect(await tasksOf()).toEqual([]);
  });

  it('gives the model no way to say yes', async () => {
    const chat = await newChat();
    let pass = '';
    let card = '';
    askAi.mockImplementationOnce(async (turns, options) => {
      pass = options.taskPass;
      const { body } = await as(ada, 'get', `/${chat}/messages`);
      card = `/api/v1/conversations/${chat}/messages/${body[0].id}/cards/1/plan/answer`;
      for (const path of [card, '/internal/tasks/plan', '/internal/tasks/approve']) {
        const response = await request(app)
          .post(path)
          .set('authorization', `Bearer ${pass}`)
          .send({ choice: 'add', version: 1, timeZone });
        expect([401, 404]).toContain(response.status);
      }
      return shows(planTool())(turns, options);
    });
    await ask(chat, 'Make a plan and add it');
    expect(await tasksOf()).toEqual([]);
  });
});

describe("another person's cards", () => {
  it('look as if they do not exist', async () => {
    const plan = await chatWith(planTool());
    const draft = await chatWith(draftTool());
    const own = await newChat(eve);
    const { steps } = planIn(plan.answer);
    const attempts = [
      press(plan.card, 'add', 1, eve),
      press(plan.card, 'decline', 1, eve),
      press(`/${own}/messages/${plan.answer.id}/cards/1`, 'add', 1, eve),
      as(eve, 'patch', `${plan.card}/plan`).send({ version: 1, steps }),
      as(eve, 'patch', `${draft.card}/email`).send({ ...email, version: 1 }),
    ];
    for (const attempt of attempts) {
      expect((await attempt).body.code).toBe('CARD_NOT_FOUND');
    }
    expect([await tasksOf(ada), await tasksOf(eve)]).toEqual([[], []]);
    expect(planIn((await messagesIn(plan.chat))[1]).status).toBe('waiting');
    await request(app)
      .post(`/api/v1/conversations${plan.card}/plan/answer`)
      .send({ choice: 'add', version: 1, timeZone })
      .expect(401);
  });
});

describe('Stop, retry, regenerate and edit', () => {
  const again = (chat: string, id: string, action: string, body: object = {}) =>
    as(ada, 'post', `/${chat}/messages/${id}/${action}`).send({ timeZone, ...body });

  it('keeps a finished card when Stop comes before the sentence', async () => {
    const chat = await newChat();
    const remote = remoteControlledAi();
    askAi.mockImplementationOnce(remote.ai);
    const response = Promise.resolve(send(chat, 'Plan'));
    await remote.started;
    remote.useTool(planTool() as ToolUse);
    await as(ada, 'post', `/${chat}/stop`).expect(204);
    expect(eventsOf(await response).at(-1)?.type).toBe('done');
    const answer = (await messagesIn(chat))[1];
    expect(answer).toMatchObject({ content: '', isStopped: true });
    await press(`/${chat}/messages/${answer!.id}/cards/1`, 'add').expect(200);
    expect(await tasksOf()).toHaveLength(3);
  });

  it('needs no sentence after a card', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(shows(draftTool(), ''));
    expect(await ask(chat, 'Draft')).toMatchObject({ content: '', isStopped: false });
  });

  it('does not press the button again for a new plan', async () => {
    const { chat, answer, card } = await chatWith(planTool());
    await press(card, 'add').expect(200);
    askAi.mockImplementation(shows(planTool()));
    await again(chat, answer.id, 'regenerate').expect(200);
    const [question, renewed] = await messagesIn(chat);
    expect(planIn(renewed)).toMatchObject({ status: 'waiting', wasAddedBefore: true });
    expect(await tasksOf()).toHaveLength(3);

    await again(chat, question!.id, 'edit', { content: 'Another plan' }).expect(200);
    const edited = (await messagesIn(chat))[1];
    expect(planIn(edited)).toMatchObject({ status: 'waiting', wasAddedBefore: true });
    expect(await tasksOf()).toHaveLength(3);
  });

  it('shows a cut-off draft as cut off, without any of it', async () => {
    const chat = await newChat();
    askAi.mockImplementationOnce(shows(unfinished, ''));
    const answer = await ask(chat, 'A very long email');
    expect(answer).toMatchObject({ content: '', tools: [unfinished] });
    expect(answer.tools[0]).not.toHaveProperty('email');
    askAi.mockImplementationOnce(says('Ok'));
    await ask(chat, 'Shorter');
    expect(askAi.mock.lastCall?.[0][1]?.content).toContain('too long');
  });

  it('keeps an old draft when the new one is cut off or fails', async () => {
    const { chat, answer } = await chatWith(draftTool());
    askAi.mockImplementationOnce(shows(unfinished, ''));
    const events = eventsOf(await again(chat, answer.id, 'regenerate').expect(200));
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'CUT_OFF' });
    askAi.mockRejectedValueOnce(new AppError(502, 'AI_FAILED', 'No.'));
    await again(chat, answer.id, 'regenerate').expect(200);
    expect((await messagesIn(chat))[1]).toEqual(answer);
  });

  it('does not change a card while a new answer is being written', async () => {
    const { chat, answer, card } = await chatWith(planTool());
    const remote = remoteControlledAi();
    askAi.mockImplementationOnce(remote.ai);
    const response = Promise.resolve(again(chat, answer.id, 'regenerate'));
    await remote.started;
    expect((await press(card, 'add').expect(409)).body.code).toBe('ALREADY_ANSWERING');
    remote.write('Hello');
    remote.finish();
    await response;
    expect(await tasksOf()).toEqual([]);
  });
});
