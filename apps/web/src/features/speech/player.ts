import { levelOf } from './voice-level';

/** How the voice arrives: 24 kHz, one channel, 16 bit, as Base64. */
const RATE = 24_000;
// A sentence that begins at this very moment would lose its first sound.
const START_SECONDS = 0.05;
// A blocked speaker never answers. A busy computer needs a moment to wake it.
const BLOCKED_MS = 8000;

export interface Player {
  /** One more sentence. It follows the ones before without a gap. */
  add: (sound: string) => void;
  /** No more will come. */
  finish: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  /** False while the next sentence is missing. */
  hasSound: () => boolean;
  /** How loud it is now, 0 to 1. */
  level: () => number;
}

interface Listeners {
  /** True while there is something to hear, false while the next sentence is missing. */
  onSound: (isSpeaking: boolean) => void;
  onEnd: () => void;
  /** The phone took the speaker away, for example for a call. */
  onInterrupt: () => void;
}

// One for the whole page, because browsers allow only a few.
let audio: AudioContext | undefined;

/** Call this directly in a click. Browsers do not let a page make a sound otherwise. */
export function wakeSpeaker(): void {
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  audio.resume().catch(() => {});
}

/** The sound is only in the memory of this page. Gives nothing if the browser forbids it. */
export async function openPlayer(listeners: Listeners): Promise<Player | undefined> {
  wakeSpeaker();
  const speaker = audio;
  if (!speaker) return undefined;
  await Promise.race([
    speaker.resume().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, BLOCKED_MS)),
  ]);
  if (speaker.state !== 'running') return undefined;

  const meter = speaker.createAnalyser();
  meter.fftSize = 1024;
  meter.connect(speaker.destination);
  const now = new Float32Array(meter.fftSize);
  const waiting = new Set<AudioBufferSourceNode>();
  let end = 0; // When the last sentence ends, on the clock of the speaker.
  let isComplete = false;
  let isPaused = false;
  let isOver = false;

  function close() {
    isOver = true;
    speaker!.removeEventListener('statechange', notice);
    for (const source of waiting) {
      source.onended = null;
      source.stop();
    }
    waiting.clear();
    meter.disconnect();
    void speaker!.suspend().catch(() => {});
  }
  function notice() {
    if (speaker!.state === 'running' || isPaused || isOver) return;
    isPaused = true;
    listeners.onInterrupt();
  }
  speaker.addEventListener('statechange', notice);

  function endOrWait() {
    if (waiting.size > 0 || isOver) return;
    if (!isComplete) return listeners.onSound(false);
    close();
    listeners.onEnd();
  }

  return {
    add: (sound) => {
      if (isOver) return;
      const samples = decode(sound);
      if (samples.length === 0) return;
      const buffer = speaker.createBuffer(1, samples.length, RATE);
      buffer.getChannelData(0).set(samples);
      const source = speaker.createBufferSource();
      source.buffer = buffer;
      source.connect(meter);
      source.onended = () => {
        waiting.delete(source);
        endOrWait();
      };
      const start = Math.max(end, speaker.currentTime + START_SECONDS);
      source.start(start);
      end = start + buffer.duration;
      waiting.add(source);
      if (waiting.size === 1) listeners.onSound(true);
    },
    finish: () => {
      isComplete = true;
      endOrWait();
    },
    // The clock of the speaker stands still, so every waiting sentence waits too.
    pause: () => {
      isPaused = true;
      void speaker.suspend().catch(() => {});
    },
    resume: () => {
      isPaused = false;
      void speaker.resume().catch(() => {});
    },
    stop: close,
    hasSound: () => waiting.size > 0,
    level: () => {
      if (isPaused || isOver) return 0;
      meter.getFloatTimeDomainData(now);
      return levelOf(now);
    },
  };
}

function decode(sound: string): Float32Array {
  const bytes = Uint8Array.from(atob(sound), (letter) => letter.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from(
    { length: bytes.length >> 1 },
    (_, at) => view.getInt16(at * 2, true) / 32768,
  );
}
