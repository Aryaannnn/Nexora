import { Mic, MicOff, Square, X, type LucideIcon } from 'lucide-react';
import type { VoiceMode } from './use-voice-mode';

/** The three round buttons. They stay in their places, so nobody has to look for them. */
export function VoiceControls(props: {
  voice: VoiceMode;
  /** An example has no microphone, so there is nothing to mute. */
  canMute: boolean;
  onClose: () => void;
}) {
  const { step, isMuted, toggleMute, stop } = props.voice;
  const isBusy = !['ready', 'choosing', 'paused', 'muted'].includes(step);
  return (
    <footer className="relative flex items-start gap-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:gap-7 sm:pb-8">
      {props.canMute && (
        <Control
          icon={isMuted ? MicOff : Mic}
          label={isMuted ? 'Unmute' : 'Mute'}
          look={
            isMuted ? 'bg-white text-void' : 'glass text-ink hover:border-line-bright'
          }
          onClick={toggleMute}
        />
      )}
      <Control
        icon={Square}
        label="Stop"
        look="bg-linear-to-br from-[#4f8dff] to-[#7a62f2] text-white hover:brightness-112"
        onClick={stop}
        isDisabled={!isBusy}
      />
      <Control
        icon={X}
        label="Close"
        look="border border-bad/40 bg-bad/12 text-bad hover:bg-bad/22"
        onClick={props.onClose}
      />
    </footer>
  );
}

function Control(props: {
  icon: LucideIcon;
  label: string;
  look: string;
  onClick: () => void;
  isDisabled?: boolean;
}) {
  const { icon: Icon, label, look, onClick, isDisabled } = props;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isDisabled}
      className="flex w-18 flex-col items-center gap-1.5 rounded-2xl text-sm text-soft disabled:opacity-40"
    >
      <span
        className={`flex size-15 items-center justify-center rounded-full transition-[filter,background-color,border-color] ${look}`}
      >
        <Icon className="size-6" aria-hidden="true" />
      </span>
      {label}
    </button>
  );
}
