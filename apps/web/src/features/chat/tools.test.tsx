import type { ToolUse } from '@assistant/contracts';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import {
  bubbles,
  click,
  createServer,
  openPage,
  remoteControlledAi,
  session,
  write,
} from './chat-test-helpers';
import { browserTimeZone } from './time-zone';

let server: ReturnType<typeof createServer>;

beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const weather = (status: ToolUse['status']): ToolUse => ({
  id: 1,
  name: 'weather',
  input: 'Paris, France',
  status,
});
const credit = () => screen.queryByRole('link', { name: 'Weather data by Open-Meteo' });

/** Asks something in an open chat, with an AI that the test controls. */
async function askInChat() {
  server.addChat('Test', 'Hi', 'Hello');
  openPage('/chats/chat-1');
  await screen.findByRole('heading', { name: 'Test' });
  const remote = remoteControlledAi();
  server.state.ai = remote.ai;
  write('Weather in Paris?');
  await screen.findByRole('button', { name: 'Stop' });
  return remote;
}

describe('the card of a tool', () => {
  it('shows a tool that runs, then that it is done, and stays', async () => {
    const remote = await askInChat();
    await remote.useTool(weather('running'));
    expect(await screen.findByText('Running…')).toBeInTheDocument();
    expect(screen.getByText('Paris, France')).toBeInTheDocument();
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument();

    await remote.useTool(weather('done'));
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.queryByText('Running…')).not.toBeInTheDocument();
    expect(screen.getByText('Thinking…')).toBeInTheDocument();

    await remote.show('It rains.');
    await remote.finish();
    await screen.findByRole('button', { name: 'Write this answer again' });
    expect(screen.getAllByText('Done')).toHaveLength(1);
    expect(credit()).toHaveAttribute('href', 'https://open-meteo.com/');
    expect(credit()).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('is there again after a refresh, also when the tool failed', async () => {
    const chat = server.addChat('Test', 'Weather?', 'I cannot reach it.');
    chat.messages[1]!.tools = [
      { id: 1, name: 'calculate', input: '<b>1 + 1</b>', status: 'done' },
      { ...weather('failed'), id: 2 },
    ];
    openPage('/chats/chat-1');
    expect(await screen.findByText('Calculator')).toBeInTheDocument();
    expect(screen.getByText('<b>1 + 1</b>')).toBeInTheDocument(); // Never as HTML.
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(credit()).toBeInTheDocument();
  });

  it('names Open-Meteo only for the weather', async () => {
    const chat = server.addChat('Test', 'Date?', 'Monday.');
    chat.messages[1]!.tools = [
      { id: 1, name: 'current_time', input: '', status: 'done' },
    ];
    openPage('/chats/chat-1');
    expect(await screen.findByText('Date and time')).toBeInTheDocument();
    expect(credit()).toBeNull();
  });

  it('disappears when the answer fails, and "Try again" starts afresh', async () => {
    const remote = await askInChat();
    await remote.useTool(weather('running'));
    await remote.fail(new Error('The AI could not answer.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not answer');
    expect(screen.queryByText('Weather')).not.toBeInTheDocument();

    click('Try again');
    await screen.findByRole('button', { name: 'Stop' });
    await remote.useTool(weather('done'));
    await remote.show('It rains.');
    await remote.finish();
    await waitFor(() => expect(bubbles()).toHaveLength(4));
    expect(screen.getAllByText('Done')).toHaveLength(1);
  });

  it('hides the old card while an answer is written again', async () => {
    const chat = server.addChat('Test', 'Weather?', 'It rains.');
    chat.messages[1]!.tools = [weather('done')];
    openPage('/chats/chat-1');
    await screen.findByText('Done');
    const remote = remoteControlledAi();
    server.state.ai = remote.ai;
    click('Write this answer again');
    await screen.findByText('Thinking…');
    expect(screen.queryByText('Done')).not.toBeInTheDocument();
    await remote.useTool(weather('running'));
    expect(await screen.findByText('Running…')).toBeInTheDocument();
  });
});

describe('the time zone', () => {
  it('goes along with a message', async () => {
    await askInChat();
    expect(server.sent[0]).toMatchObject({
      content: 'Weather in Paris?',
      timeZone: browserTimeZone(),
    });
  });

  it.each([undefined, 'Etc/Unknown'])('is UTC when the browser says %s', (timeZone) => {
    const real = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...real,
      timeZone: timeZone as string,
    });
    expect(browserTimeZone()).toBe('UTC');
  });
});
