import workletAddress from './recorder-worklet.js?url&no-inline';
import { levelOf } from './voice-level';
import { RATE, toWav } from './wav';

export const MAX_SECONDS = 60;

/** A reason in words for the person. */
export class MicrophoneError extends Error {}

export interface Microphone {
  /** Ends the recording and gives it as a WAV file. */
  finish: () => Promise<ArrayBuffer>;
  /** Forgets everything but the newest seconds, while nobody has spoken yet. */
  forgetAllBut: (seconds: number) => void;
  /** Ends it and throws everything away. */
  cancel: () => void;
}

interface Listeners {
  /** How long it has been open, and how loud it is now, from 0 to 1. */
  onSound: (seconds: number, level: number) => void;
  /** The microphone was unplugged, or taken away by the phone. */
  onEnd: () => void;
}

/**
 * Records in the memory of this page. Nothing goes into a file, and nothing leaves the
 * page before the person presses the button again.
 */
export async function openMicrophone({ onSound, onEnd }: Listeners): Promise<Microphone> {
  // Browsers hide the microphone on addresses that are not secure.
  if (!window.isSecureContext) {
    throw new MicrophoneError(
      'The microphone works only on a secure address. On your phone, use the https address from Tailscale.',
    );
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    throw new MicrophoneError('This browser cannot record. Please try a newer one.');
  }
  // Before the first `await`: Safari allows it only directly after a click.
  const audio = new AudioContext();
  let stream: MediaStream;
  try {
    // It fails when the recording is cancelled first. Then nobody needs it any more.
    audio.resume().catch(() => {});
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    void audio.close();
    throw new MicrophoneError(wordsFor(error), { cause: error });
  }
  // Without a click, Safari allows it only now, while the microphone is on.
  audio.resume().catch(() => {});

  const pieces: Float32Array[] = [];
  let length = 0;
  let heard = 0; // Also what was forgotten.
  function close() {
    // Also turns off the red sign that the browser shows.
    for (const track of stream.getTracks()) track.stop();
    if (audio.state !== 'closed') void audio.close();
  }

  try {
    await audio.audioWorklet.addModule(workletAddress);
  } catch (error) {
    close();
    throw new MicrophoneError('Recording could not start. Please try again.', {
      cause: error,
    });
  }
  const recorder = new AudioWorkletNode(audio, 'recorder', {
    channelCount: 1,
    channelCountMode: 'explicit',
  });
  const most = MAX_SECONDS * audio.sampleRate;
  recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    if (length >= most) return;
    const piece = data.subarray(0, most - length);
    pieces.push(piece);
    length += piece.length;
    heard += piece.length;
    onSound(heard / audio.sampleRate, levelOf(piece));
  };
  for (const track of stream.getTracks()) track.addEventListener('ended', onEnd);
  // Some browsers run only what leads to the speaker. The recorder itself gives silence.
  audio.createMediaStreamSource(stream).connect(recorder).connect(audio.destination);

  return {
    finish: async () => {
      const rate = audio.sampleRate;
      close();
      const all = new Float32Array(length);
      let at = 0;
      for (const piece of pieces) {
        all.set(piece, at);
        at += piece.length;
      }
      pieces.length = 0;
      return toWav(await changeRate(all, rate));
    },
    forgetAllBut: (seconds) => {
      while (pieces[0] && length - pieces[0].length >= seconds * audio.sampleRate) {
        length -= pieces.shift()!.length;
      }
    },
    cancel: () => {
      pieces.length = 0;
      close();
    },
  };
}

/** The browser's own converter also removes the high tones that would sound wrong. */
async function changeRate(samples: Float32Array, rate: number) {
  if (rate === RATE || samples.length === 0) return samples;
  const length = Math.max(1, Math.floor((samples.length * RATE) / rate));
  const offline = new OfflineAudioContext(1, length, RATE);
  const sound = offline.createBuffer(1, samples.length, rate);
  sound.getChannelData(0).set(samples);
  const source = offline.createBufferSource();
  source.buffer = sound;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

function wordsFor(error: unknown): string {
  switch ((error as { name?: unknown } | undefined)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'The browser does not let Nexora use the microphone. Allow it in the settings of this page, next to the address.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found. Connect one and try again.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The microphone does not work now. Perhaps another program is using it.';
    default:
      return 'Recording could not start. Please try again.';
  }
}
