import { useCallback, useEffect, useRef, useState } from 'react';
import { voiceTurns } from '../../data/sample';
import { useApp } from '../../data/store';
import type { Message } from '../../data/types';
import {
  imitateSpeech,
  MicrophoneError,
  openMicrophone,
  silence,
  speak,
  type Microphone,
  type MicrophoneProblem,
} from '../../services/voice';

export type VoiceState =
  'idle' | 'starting' | 'listening' | 'thinking' | 'speaking' | 'paused' | 'error';

const SPEECH_LEVEL = 0.12; // Louder than this counts as talking.
const PAUSE_MS = 1300; // This much silence after talking means "your turn".
const DEMO_LISTEN_MS = 3400;
const THINK_MS = 1600;

const said = (role: Message['role'], content: string): Message => ({
  id: crypto.randomUUID(),
  role,
  content,
  status: 'done',
});

/**
 * Runs a spoken conversation: listen, think, speak, and listen again.
 *
 * Real here: the microphone, the reaction to your voice, noticing when you stop, and
 * the computer's voice. Prepared here: what you said and what Nexora answers. The real
 * app gets those from faster-whisper and Ollama, at the two marked places.
 */
export function useVoice() {
  const [state, setState] = useState<VoiceState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [problem, setProblem] = useState<MicrophoneProblem>();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');

  const sound = useRef(silence());
  const microphone = useRef<Microphone>(undefined);
  const transcript = useRef<Message[]>([]);
  const turn = useRef(0);
  const saidSoFar = useRef('');
  const isOpen = useRef(true);

  const getSound = useCallback(() => sound.current, []);
  const getLevel = useCallback(() => sound.current.level, []);

  // Measure or imitate the sound on every frame, and notice the end of a sentence.
  useEffect(() => {
    let frame = 0;
    let hasSpoken = false;
    let quietSince = performance.now();
    const startedAt = performance.now();

    function loop(now: number) {
      const isListening = state === 'listening' && !isMuted;
      if (state === 'speaking' || (isListening && isDemo)) {
        imitateSpeech(sound.current, now / 1000);
      } else if (isListening && microphone.current) {
        microphone.current.read(sound.current);
        if (sound.current.level > SPEECH_LEVEL) {
          hasSpoken = true;
          quietSince = now;
        }
      } else {
        sound.current.level *= 0.9;
        for (let i = 0; i < sound.current.bands.length; i++)
          sound.current.bands[i]! *= 0.9;
      }

      const isDone = isDemo
        ? now - startedAt > DEMO_LISTEN_MS
        : hasSpoken && now - quietSince > PAUSE_MS;
      if (isListening && isDone) setState('thinking');
      else frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [state, isMuted, isDemo]);

  // Thinking. REAL APP: send the recording to faster-whisper, then the text to Ollama.
  useEffect(() => {
    if (state !== 'thinking') return;
    const next = voiceTurns[turn.current % voiceTurns.length]!;
    setQuestion(next.question);
    setAnswer('');
    const timer = setTimeout(() => setState('speaking'), THINK_MS);
    return () => clearTimeout(timer);
  }, [state]);

  // Speaking. REAL APP: play the audio that Piper makes, and measure its loudness.
  useEffect(() => {
    if (state !== 'speaking') return;
    const next = voiceTurns[turn.current % voiceTurns.length]!;
    const { voiceName, voiceSpeed } = useApp.getState().preferences;
    saidSoFar.current = '';
    let hasEnded = false;
    const stopSpeaking = speak({
      text: next.answer,
      voiceName,
      speed: voiceSpeed,
      onProgress: (text) => {
        saidSoFar.current = text;
        setAnswer(text);
      },
      onEnd: () => {
        hasEnded = true;
        setState('listening');
      },
    });
    return () => {
      if (!hasEnded) stopSpeaking();
      // Also after an interruption: keep what was really said, not the whole answer.
      if (saidSoFar.current) {
        transcript.current.push(
          said('user', next.question),
          said('assistant', saidSoFar.current),
        );
        turn.current += 1;
      }
    };
  }, [state]);

  // Never leave the microphone on after this screen has closed.
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
      microphone.current?.close();
      microphone.current = undefined;
    };
  }, []);

  async function start() {
    setProblem(undefined);
    setIsMuted(false);
    setState('starting');
    try {
      const opened = await openMicrophone();
      if (!isOpen.current) return opened.close(); // They left while the browser asked.
      microphone.current = opened;
      setIsDemo(false);
      setState('listening');
    } catch (error) {
      setProblem(error instanceof MicrophoneError ? error.problem : 'blocked');
      setState('error');
    }
  }

  function startDemo() {
    setProblem(undefined);
    setIsDemo(true);
    setIsMuted(false);
    setState('listening');
  }

  function toggleMute() {
    microphone.current?.setMuted(!isMuted);
    setIsMuted(!isMuted);
  }

  return {
    state,
    isMuted,
    isDemo,
    problem,
    question,
    answer,
    getSound,
    getLevel,
    getTranscript: () => transcript.current,
    start,
    startDemo,
    toggleMute,
    /** "I have finished", for people who do not want to wait for the silence. */
    finishTalking: () => setState('thinking'),
    interrupt: () => setState('listening'),
    pause: () => setState('paused'),
    resume: () => setState('listening'),
  };
}
