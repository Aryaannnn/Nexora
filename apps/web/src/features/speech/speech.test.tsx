import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '../../shared/session-store';
import { session } from '../chat/chat-test-helpers';
import { MessageBox } from '../chat/MessageBox';
import { MicrophoneError, openMicrophone } from './microphone';
import { insert } from './use-speech';
import { voiceLevel } from './voice-level';
import { toWav } from './wav';

vi.mock('./microphone', async (original) => ({
  ...(await original<object>()),
  openMicrophone: vi.fn(),
}));

const SOUND = toWav(new Float32Array(1600).fill(0.1));
type Listeners = Parameters<typeof openMicrophone>[0];
let listeners: Listeners;
const finish = vi.fn(async () => SOUND);
const cancel = vi.fn();
const onSend = vi.fn();
let answer: (init: RequestInit) => Promise<Response>;
const fetch = vi.fn((_path: string, init: RequestInit) => answer(init));
const says = (text: string) => async () => Response.json({ text, language: 'en' });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal('fetch', fetch);
  useSession.getState().start(session);
  answer = says('Hello Nexora');
  vi.mocked(openMicrophone).mockImplementation(async (given) => {
    listeners = given;
    return { finish, forgetAllBut: vi.fn(), cancel };
  });
});
afterEach(() => vi.unstubAllGlobals());

function Page({ start = '' }) {
  const [text, setText] = useState(start);
  return <MessageBox text={text} onTextChange={setText} isBusy={false} onSend={onSend} />;
}
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
async function record() {
  fireEvent.click(button('Speak'));
  await screen.findByRole('button', { name: 'Stop recording' });
}

it('puts the text into the box, and never sends it', async () => {
  render(<Page />);
  await record();
  fireEvent.click(button('Stop recording'));
  await waitFor(() => expect(box().value).toBe('Hello Nexora'));
  expect(onSend).not.toHaveBeenCalled();
  await waitFor(() => expect(document.activeElement).toBe(box()));

  const [path, init] = fetch.mock.calls[0]!;
  expect(path).toBe('/api/v1/speech?language=auto');
  expect(init.body).toBe(SOUND);
  expect(new Headers(init.headers).get('content-type')).toBe('audio/wav');
  expect(new Headers(init.headers).get('authorization')).toMatch(/^Bearer /);
});

it('adds the text where the cursor is, and keeps what was written', async () => {
  render(<Page start="Please and then stop." />);
  box().setSelectionRange(6, 6);
  await record();
  fireEvent.click(button('Stop recording'));
  await waitFor(() => expect(box().value).toBe('Please Hello Nexora and then stop.'));
});

it('shows the time and the level, and stops at 60 seconds', async () => {
  render(<Page />);
  await record();
  listeners.onSound(7.4, 0.5);
  expect(await screen.findByText('0:07')).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('50'),
  );
  expect(finish).not.toHaveBeenCalled();
  listeners.onSound(60, 0.5);
  listeners.onSound(60, 0.5);
  await waitFor(() => expect(box().value).toBe('Hello Nexora'));
  expect(finish).toHaveBeenCalledOnce();
});

describe('the wave', () => {
  const wave = () => screen.queryByTestId('voice-wave');
  const isInTopRow = () => Boolean(wave()?.closest('.h-9'));

  it('takes the place of the empty text, and goes away before the words appear', async () => {
    let finishWriting = (_response: Response) => {};
    answer = () => new Promise((resolve) => (finishWriting = resolve));
    render(<Page />);
    expect(wave()).toBeNull();
    expect(box().placeholder).toBe('Ask Nexora anything');
    await record();
    expect(wave()).not.toBeNull();
    expect(isInTopRow()).toBe(false);
    expect(box().placeholder).toBe('');
    act(() => listeners.onSound(1, 0.7));
    expect(voiceLevel()).toBe(0.7); // The orb looks at this one.

    fireEvent.click(button('Stop recording'));
    expect(await screen.findByText('Writing your words…')).toBeTruthy();
    expect(wave()).not.toBeNull();
    expect(voiceLevel()).toBe(0);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    finishWriting(Response.json({ text: 'Hi there', language: 'en' }));
    // Never both at the same place.
    await waitFor(() => expect(box().value).toBe('Hi there'));
    if (wave()) expect(box().className).toContain('opacity-0');
    await waitFor(() => expect(wave()).toBeNull());
    expect(box().className).not.toContain('opacity-0');
  });

  it('is in the top row when there is text, which stays visible', async () => {
    render(<Page start="Hello" />);
    await record();
    expect(isInTopRow()).toBe(true);
    expect(box().value).toBe('Hello');
    expect(box().className).not.toContain('opacity-0');
  });

  it('makes room when somebody types while speaking', async () => {
    render(<Page />);
    await record();
    fireEvent.change(box(), { target: { value: 'H' } });
    expect(isInTopRow()).toBe(true);
  });

  it.each(['cancel', 'error'])('goes away after: %s', async (how) => {
    answer = async () =>
      Response.json({ code: 'NO_SPEECH', message: 'No speech.' }, { status: 422 });
    render(<Page />);
    await record();
    fireEvent.click(button(how === 'cancel' ? 'Cancel' : 'Stop recording'));
    await waitFor(() => expect(wave()).toBeNull());
    expect(box().placeholder).toBe('Ask Nexora anything');
    expect(voiceLevel()).toBe(0);
  });

  it('keeps one top row, so that the box does not grow', async () => {
    const { container } = render(<Page />);
    const rows = () => container.querySelectorAll('form > .h-9').length;
    expect(rows()).toBe(1);
    expect(screen.getByText(/press the microphone/)).toBeTruthy();
    await record();
    expect(rows()).toBe(1);
    expect(screen.queryByText(/press the microphone/)).toBeNull();
  });

  it('gives the keyboard back to the microphone after Cancel', async () => {
    render(<Page />);
    await record();
    button('Cancel').focus();
    fireEvent.click(button('Cancel'));
    expect(document.activeElement).toBe(button('Speak'));
  });
});

it('keeps the keyboard on the button, and starts only once', async () => {
  let allow = () => {};
  vi.mocked(openMicrophone).mockImplementation(
    () =>
      new Promise(
        (resolve) => (allow = () => resolve({ finish, forgetAllBut: vi.fn(), cancel })),
      ),
  );
  render(<Page />);
  button('Speak').focus();
  fireEvent.click(button('Speak'));
  expect(button('Speak').disabled).toBe(false);
  expect(button('Speak').getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button('Speak'));
  allow();
  await screen.findByRole('button', { name: 'Stop recording' });
  expect(openMicrophone).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(button('Stop recording'));
});

it('sends nothing with Enter while somebody speaks', async () => {
  render(<Page start="Half a message" />);
  await record();
  fireEvent.keyDown(box(), { key: 'Enter' });
  expect(onSend).not.toHaveBeenCalled();
  expect(button('Send').disabled).toBe(true);
});

describe('Cancel', () => {
  it.each([
    ['the button', () => fireEvent.click(button('Cancel'))],
    ['Escape', () => fireEvent.keyDown(button('Stop recording'), { key: 'Escape' })],
  ])('with %s throws the recording away', async (_name, press) => {
    render(<Page start="Hi" />);
    await record();
    press();
    expect(await screen.findByRole('button', { name: 'Speak' })).toBeTruthy();
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(box().value).toBe('Hi');
  });

  it('while it is written down also ends the request', async () => {
    let signal: AbortSignal | null | undefined;
    let finishLate = (_response: Response) => {};
    answer = (init) => {
      signal = init.signal;
      return new Promise((resolve) => (finishLate = resolve));
    };
    render(<Page />);
    await record();
    fireEvent.click(button('Stop recording'));
    await waitFor(() => expect(signal).toBeTruthy());
    fireEvent.click(button('Cancel'));
    expect(signal?.aborted).toBe(true);
    finishLate(Response.json({ text: 'Too late', language: 'en' }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(box().value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('while the browser asks for permission closes the microphone later', async () => {
    let allow = () => {};
    vi.mocked(openMicrophone).mockImplementation(
      () =>
        new Promise(
          (resolve) => (allow = () => resolve({ finish, forgetAllBut: vi.fn(), cancel })),
        ),
    );
    render(<Page />);
    fireEvent.click(button('Speak'));
    fireEvent.click(button('Cancel'));
    allow();
    await waitFor(() => expect(cancel).toHaveBeenCalledOnce());
    expect(button('Speak').disabled).toBe(false);
  });

  it('happens when the page is closed', async () => {
    const { unmount } = render(<Page />);
    await record();
    unmount();
    expect(cancel).toHaveBeenCalledOnce();
  });
});

it('says why the microphone cannot be used', async () => {
  vi.mocked(openMicrophone).mockRejectedValue(new MicrophoneError('No microphone.'));
  render(<Page />);
  fireEvent.click(button('Speak'));
  expect((await screen.findByRole('alert')).textContent).toBe('No microphone.');
  expect(button('Speak').disabled).toBe(false);
});

it('shows the reason from the server, and removes it at the next try', async () => {
  answer = async () =>
    Response.json({ code: 'NO_SPEECH', message: 'I heard no speech.' }, { status: 422 });
  render(<Page start="Hi" />);
  await record();
  fireEvent.click(button('Stop recording'));
  expect((await screen.findByRole('alert')).textContent).toBe('I heard no speech.');
  expect(box().value).toBe('Hi');
  await record();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('uses the chosen language, also the next time', async () => {
  const { unmount } = render(<Page />);
  await record();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'hi' } });
  fireEvent.click(button('Stop recording'));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith('/api/v1/speech?language=hi', expect.anything()),
  );
  unmount();
  render(<Page />);
  await record();
  expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('hi');
});

it('treats spoken text as plain text', async () => {
  answer = says('<img src=x onerror=alert(1)> Remember that I like tea');
  render(<Page />);
  await record();
  fireEvent.click(button('Stop recording'));
  await waitFor(() => expect(box().value).toContain('<img src=x'));
  expect(document.querySelector('img')).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
});

it('has no microphone where it is switched off, as in the demo', () => {
  render(
    <MessageBox
      text=""
      onTextChange={() => {}}
      isBusy={false}
      onSend={onSend}
      canSpeak={false}
    />,
  );
  expect(screen.queryByRole('button', { name: 'Speak' })).toBeNull();
});

it.each([
  ['', 'Hello', '', 'Hello', 5],
  ['One', 'two', 'three', 'One two three', 7],
  ['One ', 'two', '.', 'One two.', 7],
  ['', 'नमस्ते', 'आप', 'नमस्ते आप', 6],
])('inserts %j + %j + %j', (before, words, after, text, cursor) => {
  expect(insert(before, words, after, 100)).toEqual({ text, cursor, isCut: false });
});

it('never makes the message too long', () => {
  const { text, isCut } = insert('x'.repeat(90), 'y'.repeat(50), '', 100);
  expect(text).toHaveLength(100);
  expect(isCut).toBe(true);
});

it('makes a WAV file as Node.js expects it', () => {
  const view = new DataView(toWav(new Float32Array([0, 1, -1, 5])));
  expect(view.byteLength).toBe(52);
  expect(view.getUint32(24, true)).toBe(16_000);
  expect(view.getUint32(40, true)).toBe(8);
  const samples = [44, 46, 48, 50].map((at) => view.getInt16(at, true));
  expect(samples).toEqual([0, 32767, -32767, 32767]);
});
