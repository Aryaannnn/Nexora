import {
  Check,
  Hand,
  Keyboard,
  Mic,
  MicOff,
  Pause,
  Play,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { Button } from '../../components/controls';
import { Orb, type OrbMood } from '../../components/Orb';
import { Particles } from '../../components/Particles';
import { saveVoiceChat, toast } from '../../data/store';
import type { MicrophoneProblem } from '../../services/voice';
import { useVoice, type VoiceState } from './use-voice';
import { Waveform } from './Waveform';

const TITLES: Record<VoiceState, string> = {
  idle: 'Ready when you are',
  starting: 'Allow the microphone',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  paused: 'Paused',
  error: 'No microphone',
};

const MOODS: Record<VoiceState, OrbMood> = {
  idle: 'idle',
  starting: 'idle',
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  paused: 'off',
  error: 'off',
};

const PROBLEMS: Record<MicrophoneProblem, string> = {
  blocked:
    'The browser blocked the microphone. Allow it with the icon next to the address, then try again.',
  missing: 'No microphone was found. Connect one, then try again.',
  unsupported:
    'This page cannot use a microphone. Open Nexora on localhost to talk to it.',
};

export function VoicePage({ onLeave }: { onLeave: () => void }) {
  const voice = useVoice();
  const { state, isMuted } = voice;
  const isTalking = state === 'listening' || state === 'thinking' || state === 'speaking';
  const isMutedNow = isMuted && state === 'listening';
  const screen = useRef<HTMLDivElement>(null);

  function leave() {
    const messages = voice.getTranscript();
    saveVoiceChat(messages);
    if (messages.length > 0) toast('Conversation saved to your chats');
    onLeave();
  }

  /** The one obvious thing to do now. Also runs when the orb or the space bar is hit. */
  function mainAction() {
    if (state === 'idle' || state === 'error') void voice.start();
    else if (state === 'paused') voice.resume();
    else if (state === 'speaking') voice.interrupt();
    else if (isMutedNow) voice.toggleMute();
    else if (state === 'listening') voice.finishTalking();
  }

  // Always call the newest functions without listening anew after every render.
  const actions = useRef({ mainAction, leave, toggleMute: voice.toggleMute, isTalking });
  useEffect(() => {
    actions.current = { mainAction, leave, toggleMute: voice.toggleMute, isTalking };
  });
  useEffect(() => {
    screen.current?.focus();
    function press(event: KeyboardEvent) {
      if (event.repeat) return;
      const isOnButton = event.target instanceof HTMLButtonElement;
      if (event.key === 'Escape') actions.current.leave();
      if (event.key === ' ' && !isOnButton) {
        event.preventDefault();
        actions.current.mainAction();
      }
      if (event.key.toLowerCase() === 'm' && actions.current.isTalking) {
        actions.current.toggleMute();
      }
    }
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);

  return (
    <motion.div
      ref={screen}
      role="dialog"
      aria-modal="true"
      aria-label="Voice mode"
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="fixed inset-0 z-50 flex flex-col items-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_38%,#0c1a44,#060a1a_52%,#03050c)] outline-none"
    >
      <Particles />

      <header className="relative flex w-full items-center justify-between p-4 sm:p-6">
        <p className="text-sm text-soft">
          {voice.isDemo ? 'Demo without a microphone' : 'Sample conversation'}
        </p>
        <Button icon={Keyboard} onClick={leave}>
          Text chat
        </Button>
      </header>

      <div className="relative flex min-h-0 w-full flex-1 flex-col items-center justify-center">
        <motion.button
          type="button"
          onClick={mainAction}
          aria-label={mainLabel(state, isMutedNow)}
          initial={{ scale: 0.7 }}
          animate={{ scale: 1 }}
          exit={{ scale: 0.8 }}
          transition={{ type: 'spring', bounce: 0.2, duration: 0.9 }}
          className="relative aspect-square w-[min(100vw,33rem,56vh)] rounded-full outline-offset-[-3rem]"
        >
          <Waveform getSound={voice.getSound} />
          <Orb
            mood={isMutedNow ? 'off' : MOODS[state]}
            getLevel={voice.getLevel}
            className="w-full"
          />
        </motion.button>

        <div className="-mt-3 flex min-h-46 w-full max-w-2xl flex-col items-center px-5 text-center">
          <h1
            aria-live="polite"
            className="text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            {isMutedNow ? 'You are muted' : TITLES[state]}
          </h1>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={state === 'speaking' || state === 'thinking' ? 'talk' : state}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="mt-3 w-full"
            >
              <Words voice={voice} isMuted={isMutedNow} />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <footer className="relative mb-7 flex items-start gap-3 sm:mb-10 sm:gap-5">
        {isTalking && (
          <Control
            icon={isMuted ? MicOff : Mic}
            label={isMuted ? 'Unmute' : 'Mute'}
            isOn={isMuted}
            onClick={voice.toggleMute}
          />
        )}
        {isTalking ? (
          <Control icon={Pause} label="Pause" onClick={voice.pause} />
        ) : (
          state !== 'starting' &&
          state !== 'error' && (
            <Control
              isMain
              icon={state === 'paused' ? Play : Mic}
              label={state === 'paused' ? 'Resume' : 'Start talking'}
              onClick={mainAction}
            />
          )
        )}
        {state === 'speaking' && (
          <Control isMain icon={Hand} label="Interrupt" onClick={voice.interrupt} />
        )}
        {state === 'listening' && !isMuted && (
          <Control isMain icon={Check} label="Done" onClick={voice.finishTalking} />
        )}
        <Control isEnd icon={X} label="End" onClick={leave} />
      </footer>
    </motion.div>
  );
}

function mainLabel(state: VoiceState, isMuted: boolean): string {
  if (isMuted) return 'Unmute';
  if (state === 'speaking') return 'Interrupt';
  if (state === 'listening') return 'I have finished talking';
  if (state === 'paused') return 'Resume';
  return 'Start talking';
}

function Words(props: { voice: ReturnType<typeof useVoice>; isMuted: boolean }) {
  const { state, problem, question, answer, isDemo, start, startDemo } = props.voice;

  if (state === 'error') {
    return (
      <>
        <p className="mx-auto max-w-md text-soft">{PROBLEMS[problem ?? 'blocked']}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Button onClick={() => void start()}>Try again</Button>
          <Button kind="primary" onClick={startDemo}>
            Watch the demo
          </Button>
        </div>
      </>
    );
  }
  if (state === 'thinking' || state === 'speaking') {
    return (
      <>
        <p className="text-soft">“{question}”</p>
        <p className="mt-3 text-lg leading-relaxed text-balance">{answer}</p>
      </>
    );
  }
  return (
    <p className="mx-auto max-w-md text-soft">
      {props.isMuted
        ? 'Nexora cannot hear you. Tap the orb to speak again.'
        : {
            idle: 'Tap the orb and start talking. Your voice is not recorded.',
            starting: 'Your browser is asking for permission.',
            listening: isDemo
              ? 'The demo is talking for you.'
              : 'Say something, then pause. Nexora notices when you have finished.',
            paused: 'The microphone is off for now.',
          }[state]}
    </p>
  );
}

function Control(props: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  isMain?: boolean;
  isOn?: boolean;
  isEnd?: boolean;
}) {
  const look = props.isMain
    ? 'bg-linear-to-br from-[#4f8dff] to-[#7a62f2] text-white shadow-[0_0_44px_-8px_#5b95ff] hover:brightness-112'
    : props.isEnd
      ? 'border border-bad/40 bg-bad/12 text-bad hover:bg-bad/22'
      : props.isOn
        ? 'bg-white text-void'
        : 'glass text-ink hover:border-line-bright';
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="group flex w-18 flex-col items-center gap-2 text-sm text-soft"
    >
      <span
        className={`flex size-15 items-center justify-center rounded-full transition-[filter,background-color,border-color] ${look}`}
      >
        <props.icon className="size-6" />
      </span>
      <span className="whitespace-nowrap">{props.label}</span>
    </button>
  );
}
