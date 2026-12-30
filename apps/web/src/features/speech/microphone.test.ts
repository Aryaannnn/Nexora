import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openMicrophone } from './microphone';

const listeners = { onSound: vi.fn(), onEnd: vi.fn() };
const close = vi.fn(async () => {});
const stop = vi.fn();
let addModule = async () => {};

beforeEach(() => {
  vi.clearAllMocks();
  addModule = async () => {};
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('AudioWorkletNode', class {});
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      sampleRate = 48_000;
      audioWorklet = { addModule: () => addModule() };
      resume = async () => {};
      close = close;
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const answers = (getUserMedia: () => Promise<unknown>) =>
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

it.each([
  ['NotAllowedError', /does not let Nexora use the microphone/],
  ['NotFoundError', /No microphone was found/],
  ['NotReadableError', /another program/],
  ['SomethingElse', /could not start/],
])('explains %s, and closes everything', async (name, words) => {
  answers(async () => {
    throw new DOMException('', name);
  });
  await expect(openMicrophone(listeners)).rejects.toThrow(words);
  expect(close).toHaveBeenCalledOnce();
});

it('turns the microphone off again if recording cannot start', async () => {
  answers(async () => ({ getTracks: () => [{ stop }] }));
  addModule = async () => {
    throw new Error('blocked');
  };
  await expect(openMicrophone(listeners)).rejects.toThrow(/could not start/);
  expect(stop).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});

it('names Tailscale on an address that is not secure', async () => {
  vi.stubGlobal('isSecureContext', false);
  await expect(openMicrophone(listeners)).rejects.toThrow(/https address from Tailscale/);
});

it('says when the browser is too old', async () => {
  vi.stubGlobal('navigator', {});
  await expect(openMicrophone(listeners)).rejects.toThrow(/cannot record/);
});
