import type { Receipt } from '@assistant/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { click, createServer, openPage, session, write } from '../chat/chat-test-helpers';
import { describeSteps, describeTime } from './words';

const quiet: Receipt = {
  state: 'nothing-left',
  outcome: 'done',
  finishedAt: '2026-01-01T00:00:00.000Z',
  durationMs: 74_000,
  model: 'qwen3.5:4b',
  modelCalls: 1,
  tools: [],
  documentIds: [],
  sent: [],
  changed: [],
  isLocked: false,
  refused: [],
};
const weather: Receipt = {
  ...quiet,
  state: 'something-left',
  modelCalls: 2,
  tools: [{ name: 'weather', count: 1 }],
  sent: [
    { to: 'open-meteo', what: 'place-name', result: 'sent', count: 1 },
    { to: 'open-meteo', what: 'coordinates', result: 'sent', count: 1 },
  ],
};

let server: ReturnType<typeof createServer>;
beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

/** Opens a chat whose answer has this receipt, and then the receipt. */
async function open(receipt: Receipt) {
  const chat = server.addChat('Weather', 'Weather?', 'It rains.');
  chat.messages[1]!.receipt = receipt;
  openPage(`/chats/${chat.id}`);
  fireEvent.click(await screen.findByRole('button', { name: /^Receipt:/ }));
  return within(screen.getByRole('dialog', { name: 'Receipt' }));
}

describe('a receipt', () => {
  it.each([
    [2, '2 memories were given to the model.'],
    [0, 'No memories were given to the model.'],
  ])('says that %s memories were given', async (memories, words) => {
    const details = await open({ ...quiet, memories });
    expect(details.getByText(words)).toBeTruthy();
  });

  it.each([
    ['nothing-left', 'Nothing left your PC'],
    ['something-left', 'Something left your PC'],
    ['not-known', 'Not known'],
  ] as const)('says %s in words and with an icon', async (state, words) => {
    const chat = server.addChat('Hi', 'Hi', 'Hello.');
    chat.messages[1]!.receipt = { ...quiet, state };
    openPage(`/chats/${chat.id}`);
    const button = await screen.findByRole('button', { name: `Receipt: ${words}` });
    expect(button.querySelector('svg')).toBeInTheDocument();
  });

  it('lists what the weather sent, the model, the steps and the time', async () => {
    const receipt = await open(weather);
    for (const line of [
      'The name of a place went to Open-Meteo.',
      'The coordinates of a place went to Open-Meteo.',
      'Weather',
      'No task was changed.',
      'Nothing that we know of.',
      'qwen3.5:4b',
      '3: 2 calls to the model, 1 tool',
      '1 min 14 s',
      'What this cannot prove',
    ]) {
      expect(receipt.getByText(line)).toBeInTheDocument();
    }
    click('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says what was refused, and not who caused it', async () => {
    const receipt = await open({
      ...{ ...quiet, isLocked: true },
      tools: [{ name: 'search_documents', count: 1 }],
      changed: [{ kind: 'added', count: 2 }],
      refused: [
        { what: 'add_task', reason: 'after-reading', count: 1 },
        { what: 'complete_task', reason: 'limit', count: 2 },
        { what: 'request', reason: 'address', count: 1 },
      ],
    });
    for (const line of [
      '2 tasks added.',
      'Changing tasks was locked, because Nexora read a file for this answer.',
      'Nexora tried to add a task after reading a file. Refused.',
      'Nexora tried to complete a task, but a limit was reached (2 times). Refused.',
      'Nexora tried to contact an address that is not allowed. Refused.',
    ]) {
      expect(receipt.getByText(line)).toBeInTheDocument();
    }
  });

  it('names a file, but not one that was deleted', async () => {
    server.files.push({
      ...{ id: 'file-1', name: 'handbook.pdf', kind: 'pdf', size: 1, status: 'ready' },
      ...{ problem: null, pageCount: 1, emptyPages: 0 },
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const receipt = await open({ ...quiet, documentIds: ['file-1', 'file-2'] });
    expect(await receipt.findByText('Read: handbook.pdf')).toBeInTheDocument();
    expect(receipt.getByText('Read: a file that was deleted')).toBeInTheDocument();
  });

  it('claims nothing if the record is missing', async () => {
    const receipt = await open({
      ...{ ...quiet, state: 'not-known', outcome: 'stopped' },
      ...{ model: null, modelCalls: null },
    });
    expect(receipt.getByText(/^The record of this answer is missing/)).toBeVisible();
    expect(receipt.queryByText('Nothing.')).toBeNull();
    expect(receipt.queryByText('No tools.')).toBeNull();
    expect(receipt.getByText('Stopped')).toBeInTheDocument();
  });

  it('says that nothing was sent without a connection', async () => {
    const sent = [{ ...weather.sent[0]!, result: 'no-connection' as const }];
    const receipt = await open({ ...weather, state: 'not-known', sent });
    expect(
      receipt.getByText(
        'The name of a place was not sent: there was no connection to Open-Meteo.',
      ),
    ).toBeInTheDocument();
  });
});

it('an old answer says that it has no receipt', async () => {
  const chat = server.addChat('Old', 'Hi', 'Hello.');
  openPage(`/chats/${chat.id}`);
  expect(await screen.findByText('No receipt')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Receipt/ })).toBeNull();
});

it('a failed try shows its receipt at the question', async () => {
  const chat = server.addChat('Weather', 'Weather?');
  chat.messages[0]!.receipt = { ...weather, outcome: 'failed' };
  openPage(`/chats/${chat.id}`);
  const question = await screen.findByRole('article', { name: 'You' });
  expect(within(question).getByText(/One try gave no answer/)).toBeInTheDocument();
  click('Receipt: Something left your PC');
  expect(screen.getByText('Failed')).toBeInTheDocument();
});

describe('the home page', () => {
  it.each([
    [quiet, 'Last answer: Nothing left your PC'],
    [weather, 'Last answer: Something left your PC'],
  ])('says in words what the orb shows', async (receipt, words) => {
    server.addChat('Weather', 'Weather?', 'It rains.');
    server.state.latestReceipt = receipt;
    openPage();
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('says so if the answers are older than receipts', async () => {
    server.addChat('Old', 'Hi', 'Hello.');
    openPage();
    expect(await screen.findByText('Last answer: no receipt')).toBeInTheDocument();
  });

  it('says nothing to a new person', async () => {
    openPage();
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();
    expect(screen.queryByText(/^Last answer/)).toBeNull();
  });

  it('asks again after a new answer', async () => {
    const router = openPage();
    await screen.findByText('No chats yet.');
    server.state.latestReceipt = weather;
    write('Weather?');
    await screen.findByText('I am Nexora.');
    await waitFor(() => expect(screen.queryByText('Thinking…')).toBeNull());
    await router.navigate('/');
    expect(await screen.findByText('Last answer: Something left your PC')).toBeVisible();
  });
});

it('describes steps and times', () => {
  expect(describeSteps(quiet)).toBe('1: 1 call to the model, 0 tools');
  expect(describeTime(400)).toBe('Less than a second');
  expect(describeTime(59_700)).toBe('1 min 0 s');
});
