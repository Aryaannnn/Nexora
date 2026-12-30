import { Pause, Play, Square, Volume2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { VoiceWave } from '../../components/VoiceWave';
import {
  continueListening,
  pauseListening,
  startListening,
  stopListening,
  useListen,
  type AnswerPlace,
} from './use-listen';
import { voiceLevel } from './voice-level';

/** The answers that are on the page now. */
const shown = new Set<string>();

/** Reads one answer aloud. On a phone it has its own row, so that nothing jumps. */
export function ListenButton({ place }: { place: AnswerPlace }) {
  const { messageId } = place;
  const isMine = useListen((state) => state.messageId === messageId);
  const step = useListen((state) =>
    state.messageId === messageId ? state.step : 'idle',
  );
  const note = useListen((state) => (isMine ? state.note : undefined));
  const isMicrophoneOn = useListen((state) => state.isMicrophoneOn);
  const first = useRef<HTMLButtonElement>(null);

  // The person left the chat, or a new answer takes the place of this one.
  useEffect(() => {
    shown.add(messageId);
    return () => {
      shown.delete(messageId);
      // React may take a part away and put it back at once. That is not leaving.
      queueMicrotask(() => {
        if (shown.has(messageId)) return;
        if (useListen.getState().messageId === messageId) stopListening();
      });
    };
  }, [messageId]);

  function stop() {
    stopListening();
    first.current?.focus(); // The Stop button goes away.
  }

  const isOn = step !== 'idle';
  const [icon, label, onClick]: [LucideIcon, string, () => void] = !isOn
    ? [Volume2, 'Listen', () => void startListening(place)]
    : step === 'paused'
      ? [Play, 'Continue', continueListening]
      : [Pause, 'Pause', pauseListening];
  return (
    <div className="flex min-h-9 max-w-full basis-full flex-wrap items-center text-sm sm:basis-auto">
      <span role="status" className="sr-only">
        {step === 'loading' && 'Getting the voice ready.'}
        {step === 'speaking' && 'Reading aloud.'}
        {step === 'paused' && 'Paused.'}
      </span>
      {/* One button for all three, so that the keyboard stays on it. */}
      <Small ref={first} {...{ icon, label, onClick }} isOff={!isOn && isMicrophoneOn} />
      {isOn && (
        <>
          <Small icon={Square} label="Stop" onClick={stop} />
          <VoiceWave
            mode={step === 'loading' ? 'writing' : 'speaking'}
            level={voiceLevel}
            className="ml-1 h-8 w-28 transition-opacity duration-150 starting:opacity-0"
          />
        </>
      )}
      {note && (
        <p
          role={note.isProblem ? 'alert' : 'status'}
          className={`px-2 ${note.isProblem ? 'text-bad' : 'text-soft'}`}
        >
          {note.text}
        </p>
      )}
    </div>
  );
}

function Small(props: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  isOff?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  const { icon: Icon, label, onClick, isOff, ref } = props;
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => !isOff && onClick()}
      // Not `disabled`: the browser would take the keyboard away from it.
      aria-disabled={isOff}
      className="flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-soft transition-colors hover:bg-white/7 hover:text-ink aria-disabled:opacity-45"
    >
      <Icon className="size-4" aria-hidden="true" />
      {label}
    </button>
  );
}
