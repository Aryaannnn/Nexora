import type { ListenEvent } from '@assistant/contracts';
import {
  act,
  configure,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { click, createServer, openPage, session, write } from '../chat/chat-test-helpers';
import { openMicrophone } from './microphone';
import { useReadAloud } from './read-aloud-setting';
import { stopListening, useListen } from './use-listen';
import { voiceLevel } from './voice-level';

vi.mock('./microphone', async (original) => ({
  ...(await original<object>()),
  openMicrophone: vi.fn(async () => ({
    finish: vi.fn(),
    forgetAllBut: vi.fn(),
    cancel: vi.fn(),
  })),
}));

// As in main.tsx: React then mounts everything twice, which once stopped the speech.
configure({ reactStrictMode: true });

/** A speaker that makes no sound. Tests decide when a sentence ends. */
class Source {
  buffer?: { duration: number };
  onended: (() => void) | null = null;
  start = vi.fn((at: number) => void (this.startsAt = at));
  stop = vi.fn();
  startsAt = 0;
  connect() {}
}
let sources: Source[];
let speaker: Speaker;
let isAllowed: boolean;
class Speaker extends EventTarget {
  state = 'suspended';
  currentTime = 0;
  destination = {};
  constructor() {
    super();
    speaker = this; // eslint-disable-line @typescript-eslint/no-this-alias
  }
  change(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
  async resume() {
    if (isAllowed) this.change('running');
  }
  async suspend() {
    this.change('suspended');
  }
  createAnalyser() {
    const getFloatTimeDomainData = (out: Float32Array) => void out.fill(0.1);
    return { connect() {}, disconnect() {}, getFloatTimeDomainData };
  }
  createBuffer(_channels: number, length: number, rate: number) {
    return { duration: length / rate, getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() {
    const source = new Source();
    sources.push(source);
    return source;
  }
}

/** Half a second of silence. */
const sound: ListenEvent = { type: 'sound', sound: btoa('\0'.repeat(24_000)) };
let server: ReturnType<typeof createServer>;
let asked: string[];
let send: (...events: ListenEvent[]) => Promise<void>;
let signals: AbortSignal[];

beforeEach(() => {
  localStorage.clear();
  useReadAloud.setState({ isOn: false });
  isAllowed = true;
  sources = [];
  asked = [];
  signals = [];
  vi.stubGlobal('AudioContext', Speaker);
  server = createServer();
  server.addChat('One', 'Hi', 'First answer', 'And?', 'Second answer');
  server.addChat('Two', 'Hi', 'Other answer');
  server.state.listen = async (messageId, signal) => {
    asked.push(messageId);
    if (signal) signals.push(signal);
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (it) => void (out = it) });
    signal?.addEventListener('abort', () => out.error(new Error('stopped')));
    send = (...events) =>
      act(async () => {
        for (const event of events) {
          out.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    return new Response(body);
  };
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => {
  stopListening();
  vi.unstubAllGlobals();
});

const answers = () => screen.getAllByRole('article', { name: 'Nexora' });
const inAnswer = (index: number) => within(answers()[index]!);
async function openChat() {
  const router = openPage('/chats/chat-1');
  await screen.findByText('Second answer');
  return router;
}
async function listenTo(index: number) {
  const before = asked.length;
  fireEvent.click(inAnswer(index).getByRole('button', { name: 'Listen' }));
  await waitFor(() => expect(asked).toHaveLength(before + 1));
}
const step = () => useListen.getState().step;
const end = (source: Source) => act(async () => source.onended?.());

it('reads an answer sentence by sentence, and shows the wave', async () => {
  await openChat();
  await listenTo(0);
  expect(asked).toEqual(['One-1']);
  expect(inAnswer(0).getByText('Getting the voice ready.')).toBeInTheDocument();

  await send(sound, sound);
  expect(inAnswer(0).getByText('Reading aloud.')).toBeInTheDocument();
  expect(inAnswer(0).getByTestId('voice-wave')).toBeInTheDocument();
  expect(voiceLevel()).toBeCloseTo(0.8); // The real loudness.
  // The second one follows without a gap.
  expect(sources[1]!.startsAt).toBeCloseTo(sources[0]!.startsAt + 0.5);

  await end(sources[0]!);
  await end(sources[1]!);
  expect(step()).toBe('loading'); // The next sentence is not ready yet.
  await send(sound, { type: 'done', isCut: false });
  expect(step()).toBe('speaking');
  await end(sources[2]!);
  expect(step()).toBe('idle');
  expect(voiceLevel()).toBe(0);
  expect(screen.queryByTestId('voice-wave')).toBeNull();
});

it('pauses and goes on with one button', async () => {
  await openChat();
  await listenTo(0);
  await send(sound, { type: 'done', isCut: false });
  click('Pause');
  expect(speaker.state).toBe('suspended');
  expect(voiceLevel()).toBe(0);
  expect(step()).toBe('paused');
  click('Continue');
  expect(step()).toBe('speaking');
  await waitFor(() => expect(speaker.state).toBe('running'));
  expect(asked).toHaveLength(1);
});

it('can also pause while the next sentence is missing', async () => {
  await openChat();
  await listenTo(0);
  await send(sound);
  await end(sources[0]!);
  click('Pause');
  await send(sound);
  expect(step()).toBe('paused');
  click('Continue');
  expect(step()).toBe('speaking');
  await end(sources[1]!);
  click('Pause');
  click('Continue');
  expect(step()).toBe('loading');
});

it('stops at once, on the server too', async () => {
  await openChat();
  await listenTo(0);
  await send(sound);
  click('Stop');
  expect(sources[0]!.stop).toHaveBeenCalled();
  expect(signals[0]!.aborted).toBe(true);
  expect(step()).toBe('idle');
  expect(document.activeElement).toBe(
    inAnswer(0).getByRole('button', { name: 'Listen' }),
  );
  expect(screen.queryByRole('alert')).toBeNull();
});

it('reads only one answer at a time', async () => {
  await openChat();
  await listenTo(0);
  await send(sound);
  await listenTo(1);
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  expect(sources[0]!.stop).toHaveBeenCalled();
  expect(screen.getAllByRole('button', { name: 'Stop' })).toHaveLength(1);
});

describe('stops at once after', () => {
  it('opening the microphone, and stays quiet while it is on', async () => {
    await openChat();
    await listenTo(0);
    await send(sound);
    click('Speak');
    expect(signals[0]!.aborted).toBe(true);
    expect(sources[0]!.stop).toHaveBeenCalled();
    await screen.findByRole('button', { name: 'Stop recording' });
    fireEvent.click(inAnswer(0).getByRole('button', { name: 'Listen' }));
    expect(asked).toHaveLength(1);
    click('Cancel');
    await listenTo(0);
    expect(openMicrophone).toHaveBeenCalled();
  });

  it('leaving the chat', async () => {
    const router = await openChat();
    await listenTo(0);
    await send(sound);
    await act(() => router.navigate('/chats/chat-2'));
    expect(signals[0]!.aborted).toBe(true);
    expect(step()).toBe('idle');
  });

  it('logging out', async () => {
    await openChat();
    await listenTo(0);
    await send(sound);
    act(() => useSession.getState().end());
    expect(signals[0]!.aborted).toBe(true);
    expect(sources[0]!.stop).toHaveBeenCalled();
    expect(step()).toBe('idle');
  });
});

describe('says what is wrong when', () => {
  it('the voice is missing', async () => {
    server.state.listen = async () =>
      Response.json(
        { code: 'VOICE_MISSING', message: 'Run this once.' },
        { status: 503 },
      );
    await openChat();
    fireEvent.click(inAnswer(0).getByRole('button', { name: 'Listen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Run this once.');
    expect(step()).toBe('idle');
  });

  it('it fails in the middle', async () => {
    await openChat();
    await listenTo(0);
    await send(sound, { type: 'failed', code: 'VOICE_FAILED', message: 'Too much.' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Too much.');
  });

  it('the browser blocks the sound', async () => {
    await openChat();
    await act(() => speaker?.suspend());
    isAllowed = false; // Here the browser refuses at once. Some never answer.
    fireEvent.click(inAnswer(0).getByRole('button', { name: 'Listen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/browser blocked/);
    expect(asked).toHaveLength(0);
  });
});

it('says that only the first part was read', async () => {
  await openChat();
  await listenTo(0);
  await send(sound, { type: 'done', isCut: true });
  await end(sources[0]!);
  expect(screen.getByText(/only the first part/)).toBeInTheDocument();
});

it('is silent when another device takes over', async () => {
  await openChat();
  await listenTo(0);
  await send(sound, { type: 'failed', code: 'VOICE_MOVED_ON', message: 'Moved.' });
  expect(step()).toBe('idle');
  expect(screen.queryByText('Moved.')).toBeNull();
});

it('shows a pause when the phone takes the speaker away', async () => {
  await openChat();
  await listenTo(0);
  await send(sound);
  act(() => speaker.change('interrupted'));
  expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
});

describe('new answers', () => {
  it('are not read aloud by themselves', async () => {
    await openChat();
    write('One more');
    await screen.findByText('I am Nexora.');
    await screen.findByRole('button', { name: 'Send' });
    expect(asked).toHaveLength(0);
  });

  it('are read aloud after a click in the account window', async () => {
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: /Account and theme/ }));
    const setting = screen.getByRole('group', { name: 'Read new answers aloud' });
    expect(within(setting).getByRole('radio', { name: 'Off' })).toBeChecked();
    fireEvent.click(within(setting).getByRole('radio', { name: 'On' }));
    expect(localStorage.getItem('nexora-read-aloud')).toContain('true');
    click('Close');

    write('One more');
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatch(/^answer-/);
    await send(sound);
    expect(step()).toBe('speaking');
  });

  it('do not interrupt the one that is being read', async () => {
    useReadAloud.setState({ isOn: true });
    await openChat();
    await listenTo(0);
    await send(sound);
    write('One more');
    await screen.findByText('I am Nexora.');
    await screen.findByRole('button', { name: 'Send' });
    expect(asked).toEqual(['One-1']);
    expect(step()).toBe('speaking');
  });
});
