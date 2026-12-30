import type { ListenEvent, ToolUse } from '@assistant/contracts';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import {
  click,
  createServer,
  openPage,
  remoteControlledAi,
  says,
  session,
} from '../chat/chat-test-helpers';
import { MicrophoneError, openMicrophone } from '../speech/microphone';
import { openPlayer } from '../speech/player';
import { stopListening } from '../speech/use-listen';

vi.mock('../speech/microphone', async (original) => ({
  ...(await original<object>()),
  openMicrophone: vi.fn(),
}));
vi.mock('../speech/player', () => ({ openPlayer: vi.fn(), wakeSpeaker: vi.fn() }));

// As in main.tsx: React then mounts everything twice.
configure({ reactStrictMode: true });

/** A pretend microphone and speaker. The test says what they hear and when they end. */
interface Mic {
  onSound: (seconds: number, level: number) => void;
  onEnd: () => void;
  isOpen: boolean;
  seconds: number;
}
let mics: Mic[];
let endSpeech: () => void;
let isSpeaking: boolean;
let server: ReturnType<typeof createServer>;
let hear: (signal?: AbortSignal | null) => Promise<Response>;
let ready: string[];
let isHidden: boolean;
let getReady: () => Promise<void>;

const heard = (text: string) => async () => Response.json({ text, language: 'en' });
const refuse = (status: number, code: string, message: string) => async () =>
  Response.json({ code, message, requestId: 'r' }, { status });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  mics = [];
  ready = [];
  isSpeaking = false;
  isHidden = false;
  getReady = async () => {};
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);
  hear = heard('What is the plan?');
  vi.mocked(openMicrophone).mockImplementation(async (given) => {
    const mic: Mic = { ...given, isOpen: true, seconds: 0 };
    mics.push(mic);
    const close = () => void (mic.isOpen = false);
    const finish = async () => {
      close();
      return new ArrayBuffer(44);
    };
    return { finish, cancel: close, forgetAllBut: () => {} };
  });
  vi.mocked(openPlayer).mockImplementation(async ({ onSound, onEnd }) => {
    const stop = () => void (isSpeaking = false);
    endSpeech = () => {
      stop();
      onEnd();
    };
    const add = () => {
      isSpeaking = true;
      onSound(true);
    };
    const nothing = () => {};
    return {
      ...{ add, stop, finish: nothing, pause: nothing, resume: nothing },
      ...{ hasSound: () => isSpeaking, level: () => 0.5 },
    };
  });
  server = createServer();
  server.state.listen = async () => {
    const events: ListenEvent[] = [
      { type: 'sound', sound: '' },
      { type: 'done', isCut: false },
    ];
    return new Response(events.map((one) => `data: ${JSON.stringify(one)}\n\n`).join(''));
  };
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    if (address.startsWith('/api/v1/speech/ready')) {
      ready.push(address.split('=')[1]!);
      if (ready.at(-1) === 'new-chat') await getReady();
      return new Response(null, { status: 204 });
    }
    if (address.startsWith('/api/v1/speech')) return hear(init?.signal);
    return server.fetch(address, init);
  });
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => {
  stopListening();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const shows = (words: string) => waitFor(() => expect(title()).toBe(words));
const openMics = () => mics.filter(({ isOpen }) => isOpen);
const wait = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
const orb = () => screen.getAllByRole('button')[0]!;

/** Lets the open microphone hear something for some seconds. */
async function sound(seconds: number, level: number) {
  await act(async () => {
    const [mic] = openMics();
    for (let at = 0; mic?.isOpen && at < seconds; at += 0.04) {
      mic.seconds += 0.04;
      mic.onSound(mic.seconds, level);
    }
  });
}
async function say() {
  await sound(1, 0.9);
  await sound(1.5, 0);
}
async function open() {
  const router = openPage('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Voice mode' }));
  await shows('Listening');
  return router;
}
/** From the microphone to the moment when Nexora speaks. */
async function talk() {
  await say();
  await shows('Is this right?');
  await wait(2000);
  await shows('Speaking');
}

it('listens, sends the words, answers aloud, and listens again', async () => {
  const router = await open();
  expect(screen.getByText('Microphone on')).toBeInTheDocument();
  expect(openMics()).toHaveLength(1);

  await say();
  await shows('Is this right?');
  expect(screen.getByText(/What is the plan/)).toBeInTheDocument();
  expect(openMics()).toHaveLength(0);
  await wait(1500);
  expect(server.sent).toHaveLength(0); // There is still time for Edit and Cancel.
  await wait(500);
  await shows('Speaking');
  expect(server.sent).toEqual([
    expect.objectContaining({ content: 'What is the plan?', isSpoken: true }),
  ]);
  expect(screen.getByText('I am Nexora.')).toBeInTheDocument();
  // It would hear itself.
  expect(openMics()).toHaveLength(0);
  expect(screen.getByText('Microphone off')).toBeInTheDocument();

  await act(async () => endSpeech());
  await shows('Listening');
  expect(openMics()).toHaveLength(1);
  await talk();
  expect(server.chats).toHaveLength(1); // The same chat goes on.
  expect(server.sent).toHaveLength(2);

  // It is a normal chat, and Close leads there.
  click('Close');
  await waitFor(() => expect(router.state.location.pathname).toBe('/chats/chat-1'));
  expect(isSpeaking).toBe(false);
  expect(ready).toContain('new-chat');
  expect(ready.at(-1)).toBe('closed');
});

it('can be opened in a saved chat', async () => {
  server.addChat('Plans', 'Hi', 'Hello');
  const router = openPage('/chats/chat-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Voice mode' }));
  await shows('Listening');
  expect(router.state.location.pathname).toBe('/voice/chat-1');
  await talk();
  expect(server.chats[0]!.messages).toHaveLength(4);
});

it('waits for a tap when nobody has clicked on this page yet', async () => {
  vi.spyOn(performance, 'now').mockReturnValue(1e9);
  openPage('/voice');
  await shows('Tap the orb to start');
  expect(mics).toHaveLength(0);
  press(' ');
  await shows('Listening');
});

it('listens only when the chat model is ready, or after a tap', async () => {
  let finish = () => {};
  getReady = () => new Promise((resolve) => (finish = resolve));
  openPage('/');
  fireEvent.click(await screen.findByRole('button', { name: 'Voice mode' }));
  await shows('Getting ready');
  await wait(20_000);
  expect(mics).toHaveLength(0);
  await act(async () => finish());
  await shows('Listening');

  click('Close');
  fireEvent.click(await screen.findByRole('button', { name: 'Voice mode' }));
  await shows('Getting ready');
  fireEvent.click(orb());
  await shows('Listening');
  await act(async () => finish());
  expect(mics).toHaveLength(2); // It did not begin again.
});

describe('before the words are sent', () => {
  it('they can be edited', async () => {
    await open();
    await say();
    await shows('Is this right?');
    click('Edit');
    await wait(5000);
    expect(server.sent).toHaveLength(0);
    const box = screen.getByRole('textbox', { name: 'Your words' });
    fireEvent.change(box, { target: { value: 'What is my plan?' } });
    press('m'); // A letter, not the button.
    click('Send');
    await shows('Speaking');
    expect(server.sent[0]!.content).toBe('What is my plan?');
  });

  it('they can be thrown away', async () => {
    await open();
    await say();
    await shows('Is this right?');
    click('Cancel');
    await shows('Listening');
    await wait(3000);
    expect(server.sent).toHaveLength(0);
    expect(server.chats).toHaveLength(0);
  });
});

describe('the microphone', () => {
  it('closes after half a minute of silence', async () => {
    await open();
    await sound(29, 0);
    expect(title()).toBe('Listening');
    await sound(2, 0);
    await shows('Paused');
    expect(openMics()).toHaveLength(0);
    expect(screen.getByText(/I heard nothing for a while/)).toBeInTheDocument();
    fireEvent.click(orb());
    await shows('Listening');
  });

  it('closes when it hears only noise, three times', async () => {
    hear = refuse(422, 'NO_SPEECH', 'I heard no words.');
    await open();
    for (const count of [2, 3]) {
      await say();
      await waitFor(() => expect(mics).toHaveLength(count));
      await shows('Listening');
      expect(screen.getByText(/I heard no words/)).toBeInTheDocument();
    }
    await say();
    await shows('Paused');
    expect(screen.getByText(/only noise/)).toBeInTheDocument();
    expect(openMics()).toHaveLength(0);
    expect(server.sent).toHaveLength(0);
  });

  it('says what to do when the browser refuses it', async () => {
    vi.mocked(openMicrophone).mockRejectedValueOnce(new MicrophoneError('Allow it.'));
    openPage('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Voice mode' }));
    await shows('Paused');
    expect(screen.getByRole('alert')).toHaveTextContent('Allow it.');
    fireEvent.click(orb());
    await shows('Listening');
  });

  it('is really off while the person is muted', async () => {
    await open();
    press('m');
    await shows('You are muted');
    expect(openMics()).toHaveLength(0);
    click('Unmute');
    await shows('Listening');

    await talk();
    click('Mute');
    expect(isSpeaking).toBe(true); // Only the person is muted.
    await act(async () => endSpeech());
    await shows('You are muted');
    expect(openMics()).toHaveLength(0);
  });

  it.each([
    [
      'another tab',
      () => {
        isHidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
    ['Stop', () => click('Stop')],
    ['unplugging it', () => mics.at(-1)!.onEnd()],
  ])('is off after %s', async (_name, change) => {
    await open();
    await act(async () => change());
    await shows('Paused');
    expect(openMics()).toHaveLength(0);
  });

  it.each([
    ['Escape', () => press('Escape'), '/'],
    ['Close', () => click('Close'), '/'],
    ['logging out', () => useSession.getState().end(), '/login'],
  ])('is off after %s', async (_name, change, place) => {
    const router = await open();
    await act(async () => void change());
    await waitFor(() => expect(router.state.location.pathname).toBe(place));
    expect(openMics()).toHaveLength(0);
  });

  it('closes even if the browser gives it only after Close', async () => {
    let give = () => {};
    const cancel = vi.fn();
    const late = { finish: vi.fn(), forgetAllBut: vi.fn(), cancel };
    vi.mocked(openMicrophone).mockImplementation(
      () => new Promise((resolve) => (give = () => resolve(late))),
    );
    openPage('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Voice mode' }));
    await shows('Opening the microphone');
    click('Close');
    await act(async () => give());
    expect(cancel).toHaveBeenCalled();
  });
});

describe('a tap on the orb', () => {
  it('ends my turn in a loud place', async () => {
    await open();
    await sound(3, 0.9);
    expect(title()).toBe('Listening');
    fireEvent.click(orb());
    await shows('Is this right?');
  });

  it('interrupts Nexora, and then it listens', async () => {
    await open();
    await talk();
    fireEvent.click(orb());
    await shows('Listening');
    expect(isSpeaking).toBe(false);
    expect(openMics()).toHaveLength(1);
  });

  it('ends an answer that is still being written', async () => {
    const { ai, show } = remoteControlledAi();
    server.state.ai = ai;
    await open();
    await say();
    await shows('Is this right?');
    await wait(2000);
    await shows('Thinking');
    await show('Once upon');
    fireEvent.click(orb());
    await shows('Listening');
    await waitFor(() =>
      expect(server.chats[0]!.messages.at(-1)).toMatchObject({ isStopped: true }),
    );
    await wait(1000);
    expect(isSpeaking).toBe(false);
  });
});

describe('a card that needs a click', () => {
  const newCard = (): ToolUse => ({
    ...{ id: 1, name: 'suggest_memory', input: '', status: 'done' },
    memory: {
      ...{ status: 'waiting', text: 'I like tea', type: 'preference' },
      ...{ memoryId: 'tea', problem: null },
    },
  });
  async function openWithCard() {
    const memory = newCard();
    server.state.ai = async (write, useTool) => {
      write('Shall I remember that?');
      useTool(memory);
      return { tools: [memory] };
    };
    await open();
    await talk();
    await act(async () => endSpeech());
    await shows('Your choice');
  }

  it('waits, with the microphone off, and goes on after the click', async () => {
    await openWithCard();
    await wait(60_000);
    expect(openMics()).toHaveLength(0);
    expect(server.memories).toHaveLength(0);
    click('Save');
    await waitFor(() => expect(server.memories).toHaveLength(1));
    await shows('Listening');
  });

  it('cannot be approved with my voice', async () => {
    await openWithCard();
    hear = heard('Yes, save it.');
    server.state.ai = says('Please click on the card.');
    click('Later');
    await shows('Listening');
    await talk();
    expect(server.sent[1]!.content).toBe('Yes, save it.');
    expect(server.cardRequests).toEqual([]);
    expect(server.memories).toHaveLength(0);
  });
});

describe('when something goes wrong', () => {
  it('waits for an answer after the connection was cut', async () => {
    const { ai, finish, show } = remoteControlledAi();
    server.state.ai = ai;
    await open();
    await say();
    await shows('Is this right?');
    await wait(2000);
    await shows('Thinking');
    await show('It goes on.');
    await act(async () => server.state.cutConnection());
    await wait(1000);
    expect(title()).toBe('Thinking');
    await finish();
    await wait(3000);
    await shows('Speaking');
    expect(server.sent).toHaveLength(1);
  });

  it('keeps my words when the server cannot be reached', async () => {
    await open();
    await say();
    await shows('Is this right?');
    server.state.isOffline = true;
    await wait(2000);
    await shows('Paused');
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot be reached/);
    expect(screen.getByText(/What is the plan/)).toBeInTheDocument();
    server.state.isOffline = false;
    click('Try again');
    await shows('Speaking');
    expect(server.sent).toHaveLength(1);
  });

  it('shows why my words could not be written down', async () => {
    hear = refuse(503, 'SPEECH_MODEL_MISSING', 'The model is missing.');
    await open();
    await say();
    await shows('Paused');
    expect(screen.getByRole('alert')).toHaveTextContent('The model is missing.');
  });

  it('does not send anything for another user', async () => {
    await open();
    await say();
    await shows('Is this right?');
    const user = { ...session.user, id: '2' };
    await act(async () => useSession.getState().start({ ...session, user }));
    await wait(3000);
    expect(server.sent).toHaveLength(0);
    expect(screen.queryByText(/What is the plan/)).toBeNull();
  });

  it('does not open a chat of somebody else', async () => {
    openPage('/voice/not-mine');
    expect(await screen.findByText('This chat does not exist.')).toBeInTheDocument();
  });
});

it('answers in the background, but does not speak in a hidden tab', async () => {
  const { ai, write, finish } = remoteControlledAi();
  server.state.ai = ai;
  await open();
  await say();
  await shows('Is this right?');
  await wait(2000);
  await shows('Thinking');
  await waitFor(() => expect(server.sent).toHaveLength(1));
  isHidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  await write('Done.');
  await finish();
  await shows('Paused');
  expect(isSpeaking).toBe(false);
  isHidden = false;
  fireEvent.click(orb());
  await shows('Speaking');
});
