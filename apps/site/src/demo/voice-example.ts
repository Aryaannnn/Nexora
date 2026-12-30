import type { Message } from '@assistant/contracts';
import { useEffect, useRef, useState } from 'react';
import {
  levelOf,
  setVoiceLevel,
  setVoiceSource,
} from '../../../web/src/features/speech/voice-level';
import { wasJustClicked } from '../../../web/src/features/voice/open-click';
import type { VoiceMode } from '../../../web/src/features/voice/use-voice-mode';
import { finishedAnswer } from './writer';

export const EXAMPLE_HINT =
  'Prepared example. The microphone stays off, and nothing is sent. The real Nexora ' +
  'needs more time to think.';
const QUESTION = 'Hello, who are you?';
const ANSWER = 'Hello, I am Nexora. I run on your own computer.';
const SOUND = `${import.meta.env.BASE_URL}hello.mp3`;

/** What happens before Nexora speaks, and for how many milliseconds. */
const BEFORE = [
  { step: 'listening', words: '', ms: 3000 },
  { step: 'writing', words: '', ms: 1300 },
  { step: 'thinking', words: QUESTION, ms: 2600 },
] as const;

interface State extends Pick<VoiceMode, 'step' | 'speech' | 'words' | 'note'> {
  answer?: Message;
}
const START: State = { step: 'ready', speech: 'idle', words: '', note: undefined };
const nothing = () => {};

/** Takes the place of useVoiceMode. It opens no microphone and asks no API. */
export function useVoiceExample(): VoiceMode {
  const [state, setState] = useState(START);
  const end = useRef(nothing);

  function stop(note?: State['note']) {
    end.current();
    setState((now) => ({ ...now, step: 'ready', speech: 'idle', note }));
  }

  function play() {
    end.current();
    const timers: ReturnType<typeof setTimeout>[] = [];
    const sound = new Audio(SOUND);
    // Made now, because browsers allow sound only right after a click.
    const speaker = new AudioContext();
    end.current = () => {
      end.current = nothing;
      timers.forEach(clearTimeout);
      sound.pause();
      void speaker.close();
      setVoiceLevel(0);
    };

    let at = 0;
    for (const { step, words, ms } of BEFORE) {
      timers.push(
        setTimeout(() => {
          setState({ ...START, step, words });
          // Nobody speaks here, so this level is made up.
          if (step === 'listening') setVoiceSource(pretendedLevel);
          else setVoiceLevel(0);
        }, at),
      );
      at += ms;
    }
    timers.push(setTimeout(() => void speak(sound, speaker), at));
  }

  async function speak(sound: HTMLAudioElement, speaker: AudioContext) {
    const isMine = end.current;
    const createdAt = new Date().toISOString();
    const answer = finishedAnswer('voice-example', { text: ANSWER }, createdAt);
    setState({ ...START, step: 'speaking', speech: 'speaking', words: QUESTION, answer });
    sound.onended = () =>
      stop({
        text: 'That was the example. Tap the orb to see it again.',
        isProblem: false,
      });
    try {
      const meter = speaker.createAnalyser();
      meter.fftSize = 1024;
      speaker.createMediaElementSource(sound).connect(meter).connect(speaker.destination);
      const now = new Float32Array(meter.fftSize);
      setVoiceSource(() => {
        meter.getFloatTimeDomainData(now);
        return levelOf(now);
      });
      await speaker.resume();
      await sound.play();
    } catch {
      if (end.current !== isMine) return; // Stopped or closed meanwhile.
      stop({
        text: 'Your browser did not play the sound. Tap the orb.',
        isProblem: true,
      });
    }
  }

  const actions = useRef({ play, stop });
  useEffect(() => {
    // React may mount this page twice, so not at once.
    const first = setTimeout(() => {
      if (wasJustClicked()) actions.current.play();
    });
    const hide = () => {
      if (document.hidden) actions.current.stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(first);
      document.removeEventListener('visibilitychange', hide);
      end.current();
    };
  }, []);

  return {
    ...{ ...state, answer: state.answer, chatError: null, canTryAgain: false },
    ...{ isMuted: false, language: 'en', setLanguage: nothing, toggleMute: nothing },
    tap: () => (state.step === 'ready' ? play() : undefined),
    stop: () => stop(),
    ...{ edit: nothing, cancel: nothing, later: nothing, ask: () => undefined },
  };
}

/** Rises and falls like somebody who speaks a short sentence. */
function pretendedLevel(): number {
  const now = performance.now() / 1000;
  return (
    0.45 + 0.25 * Math.sin(now * 9) * Math.sin(now * 2.3) + 0.12 * Math.sin(now * 21)
  );
}
