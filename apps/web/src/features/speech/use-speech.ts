import type { Transcript } from '@assistant/contracts';
import { useEffect, useRef, useState } from 'react';
import { apiSendSound } from '../../shared/api-client';
import { messageFor } from '../../shared/http';
import {
  MAX_SECONDS,
  MicrophoneError,
  openMicrophone,
  type Microphone,
} from './microphone';
import { setMicrophoneOn } from './use-listen';
import { setVoiceLevel } from './voice-level';

export const LANGUAGES = { auto: 'Automatic', en: 'English', hi: 'Hindi' };
export type SpokenLanguage = keyof typeof LANGUAGES;
const KEY = 'nexora-speech-language';

type State =
  | { step: 'idle' }
  | { step: 'starting' } // The browser may ask for permission now.
  | { step: 'recording'; seconds: number }
  | { step: 'writing' };

/** From the click on the microphone to the text. It never sends a message. */
export function useSpeech(onText: (text: string) => void) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const [problem, setProblem] = useState<string>();
  const [language, setLanguage] = useState<SpokenLanguage>(savedLanguage);
  // Each recording has its own number, so that a late answer to a cancelled one is ignored.
  const current = useRef(0);
  const microphone = useRef<Microphone>(undefined);
  const request = useRef<AbortController>(undefined);
  const latest = useRef({ language, onText });
  useEffect(() => {
    latest.current = { language, onText };
  });

  function drop() {
    current.current += 1;
    microphone.current?.cancel();
    microphone.current = undefined;
    request.current?.abort(); // Ends the work on the server too.
    request.current = undefined;
  }
  // Also when the person opens another page.
  useEffect(() => drop, []);

  // The orb becomes calm when nobody records any more.
  const isRecording = state.step === 'recording';
  useEffect(() => {
    if (isRecording) return () => setVoiceLevel(0);
  }, [isRecording]);

  // Also after a failure, and when the person opens another page.
  const isOff = state.step === 'idle' || state.step === 'writing';
  useEffect(() => {
    if (isOff) setMicrophoneOn(false);
  }, [isOff]);
  useEffect(() => () => setMicrophoneOn(false), []);

  function cancel() {
    drop();
    setState({ step: 'idle' });
  }

  async function start() {
    drop();
    setMicrophoneOn(true); // Nexora is quiet from this moment on.
    const mine = current.current;
    const isMine = () => current.current === mine;
    setProblem(undefined);
    setState({ step: 'starting' });
    try {
      const opened = await openMicrophone({
        onSound: (seconds, level) => {
          if (!isMine() || !microphone.current) return;
          setVoiceLevel(level);
          // The page only changes when the timer does. The wave asks for the level itself.
          const whole = Math.floor(seconds);
          setState((now) =>
            now.step === 'recording' && now.seconds === whole
              ? now
              : { step: 'recording', seconds: whole },
          );
          if (seconds >= MAX_SECONDS) void finish();
        },
        onEnd: () => {
          if (isMine()) void finish();
        },
      });
      // Cancelled while the browser was asking for permission.
      if (!isMine()) return opened.cancel();
      microphone.current = opened;
      setState({ step: 'recording', seconds: 0 });
    } catch (error) {
      if (isMine()) fail(error);
    }
  }

  async function finish() {
    const recorded = microphone.current;
    if (!recorded) return; // A second click.
    microphone.current = undefined;
    const mine = current.current;
    const isMine = () => current.current === mine;
    const stopped = new AbortController();
    request.current = stopped;
    setState({ step: 'writing' });
    try {
      const sound = await recorded.finish();
      if (!isMine()) return;
      const path = `/speech?language=${latest.current.language}`;
      const { text } = await apiSendSound<Transcript>(path, sound, stopped.signal);
      if (!isMine()) return;
      setState({ step: 'idle' });
      latest.current.onText(text);
    } catch (error) {
      if (isMine()) fail(error);
    }
  }

  function fail(error: unknown) {
    setState({ step: 'idle' });
    setProblem(
      error instanceof MicrophoneError
        ? error.message
        : messageFor(error instanceof Error ? error : new Error()),
    );
  }

  return {
    ...{ state, problem, setProblem, language },
    ...{ start, finish: () => void finish(), cancel },
    setLanguage: (next: SpokenLanguage) => {
      setLanguage(next);
      saveLanguage(next);
    },
  };
}

export function saveLanguage(language: SpokenLanguage): void {
  try {
    localStorage.setItem(KEY, language);
  } catch {
    // Some private windows save nothing. The choice still counts for now.
  }
}

export function savedLanguage(): SpokenLanguage {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'en' || saved === 'hi' ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

/** Puts new words where the cursor is, with a space where one is missing. */
export function insert(before: string, words: string, after: string, most: number) {
  const left = before && !/\s$/.test(before) ? ' ' : '';
  const right = after && !/^[\s.,;:!?।]/.test(after) ? ' ' : '';
  const room = most - before.length - after.length - left.length - right.length;
  const added = left + words.slice(0, Math.max(0, room)).toWellFormed();
  return {
    text: before + added + right + after,
    cursor: before.length + added.length,
    isCut: words.length > room,
  };
}
