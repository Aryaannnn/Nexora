/** How loud the voice is right now, 0 to 1, and the pitches in it for the waveform. */
export interface Sound {
  level: number;
  bands: Float32Array;
}

export const BANDS = 32;
export const silence = (): Sound => ({ level: 0, bands: new Float32Array(BANDS) });

export interface Microphone {
  /** Measures the microphone now and writes the result into `sound`. */
  read: (sound: Sound) => void;
  setMuted: (isMuted: boolean) => void;
  close: () => void;
}

export type MicrophoneProblem = 'blocked' | 'missing' | 'unsupported';

/** Opens the real microphone. The sound is only measured, never recorded or sent. */
export async function openMicrophone(): Promise<Microphone> {
  // `navigator.mediaDevices` is missing on pages that are not HTTPS or localhost.
  if (!navigator.mediaDevices?.getUserMedia) throw new MicrophoneError('unsupported');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (error) {
    const isMissing = error instanceof DOMException && error.name === 'NotFoundError';
    throw new MicrophoneError(isMissing ? 'missing' : 'blocked');
  }

  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;
  context.createMediaStreamSource(stream).connect(analyser);
  const waves = new Float32Array(analyser.fftSize);
  const pitches = new Uint8Array(analyser.frequencyBinCount);

  return {
    read: (sound) => {
      analyser.getFloatTimeDomainData(waves);
      let sum = 0;
      for (const value of waves) sum += value * value;
      sound.level = Math.min(1, Math.sqrt(sum / waves.length) * 7);

      analyser.getByteFrequencyData(pitches);
      // Voices live in the lower part of the range, so leave out the rest.
      for (let i = 0; i < BANDS; i++) sound.bands[i] = (pitches[2 + i * 3] ?? 0) / 255;
    },
    setMuted: (isMuted) => {
      for (const track of stream.getAudioTracks()) track.enabled = !isMuted;
    },
    close: () => {
      for (const track of stream.getTracks()) track.stop(); // Turns the red light off.
      void context.close();
    },
  };
}

export class MicrophoneError extends Error {
  constructor(readonly problem: MicrophoneProblem) {
    super(problem);
  }
}

/** Makes up a sound that rises and falls like speech. */
export function imitateSpeech(sound: Sound, seconds: number): void {
  const syllable = Math.abs(Math.sin(seconds * 7.3) * Math.sin(seconds * 2.9 + 1));
  const breath = Math.sin(seconds * 1.1) > -0.72 ? 1 : 0.12;
  sound.level = (0.16 + 0.62 * syllable) * breath;
  for (let i = 0; i < BANDS; i++) {
    const shape = Math.exp(-(((i - 7) / 11) ** 2));
    const ripple = 0.5 + 0.5 * Math.sin(seconds * 6 + i * 0.6);
    sound.bands[i] = sound.level * (0.25 + shape * ripple);
  }
}

export const listVoices = (): SpeechSynthesisVoice[] =>
  // Voices that are not local send the text to a server, so they are left out.
  typeof speechSynthesis === 'undefined'
    ? []
    : speechSynthesis.getVoices().filter((voice) => voice.localService);

interface Speech {
  text: string;
  voiceName: string;
  speed: number;
  /** Called with everything that has been said so far. */
  onProgress: (said: string) => void;
  onEnd: () => void;
}

/**
 * Says something with a voice of this computer and returns a function that stops it.
 * Without a voice, the words still appear at speaking speed. Piper replaces this later.
 */
export function speak({ text, voiceName, speed, onProgress, onEnd }: Speech): () => void {
  let isOver = false;
  const timers: { words?: number; start?: number } = {};

  function finish(isComplete: boolean) {
    if (isOver) return;
    isOver = true;
    clearInterval(timers.words);
    clearTimeout(timers.start);
    if (isComplete) {
      onProgress(text);
      onEnd();
    }
  }

  function showWordByWord() {
    const words = text.split(' ');
    let count = 0;
    timers.words = window.setInterval(() => {
      count += 1;
      onProgress(words.slice(0, count).join(' '));
      if (count >= words.length) finish(true);
    }, 330 / speed);
  }

  const voices = listVoices();
  if (voices.length === 0) {
    showWordByWord();
    return () => finish(false);
  }

  const speech = new SpeechSynthesisUtterance(text);
  speech.voice =
    voices.find(({ name }) => name === voiceName) ??
    voices.find(({ lang }) => lang.startsWith('en')) ??
    voices[0]!;
  speech.rate = speed;
  speech.onstart = () => {
    clearTimeout(timers.start);
    if (!isOver && !timers.words) showSaid();
  };
  speech.onboundary = ({ charIndex }) => {
    const end = text.indexOf(' ', charIndex + 1);
    if (!isOver) onProgress(end < 0 ? text : text.slice(0, end));
  };
  speech.onend = () => finish(true);
  speech.onerror = () => {
    if (!isOver && !timers.words) showWordByWord();
  };
  const showSaid = () => onProgress(text.split(' ')[0] ?? '');

  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
  // Some browsers accept the request and then stay silent.
  timers.start = window.setTimeout(() => {
    speech.onend = null;
    speech.onerror = null;
    speechSynthesis.cancel();
    showWordByWord();
  }, 1500);

  return () => {
    finish(false);
    speechSynthesis.cancel();
  };
}
