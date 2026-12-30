import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { LANGUAGES, type SpokenLanguage, type useSpeech } from './use-speech';
import { MAX_SECONDS } from './microphone';

/** The top row of the message box while somebody speaks: how long, and a way out. */
export function SpeechBar(props: {
  speech: ReturnType<typeof useSpeech>;
  /** Both need the processor, so it takes several times as long. */
  isAnswering: boolean;
  onCancel: () => void;
  /** The wave, when there is text in its usual place. */
  wave?: ReactNode;
}) {
  const { speech, isAnswering, onCancel, wave } = props;
  const { state, language, setLanguage } = speech;
  const isWriting = state.step === 'writing';
  const isRecording = state.step === 'recording';
  return (
    <>
      {/* Read aloud once for each step. The timer is not, it would never be quiet. */}
      <span role="status" className="sr-only">
        {isRecording && 'Recording. Press the button again to stop.'}
        {isWriting && 'Writing your words.'}
      </span>
      <span className="size-2 shrink-0 rounded-full bg-electric" aria-hidden="true" />
      {isRecording ? (
        <span className="shrink-0 tabular-nums">
          {clock(state.seconds)}
          {/* On a phone, the wave needs this place. */}
          <span className={`text-soft ${wave ? 'hidden sm:inline' : ''}`}>
            {' '}
            / {clock(MAX_SECONDS)}
          </span>
        </span>
      ) : (
        <span className="leading-tight text-soft" aria-hidden="true">
          {!isWriting && 'Waiting for the microphone…'}
          {isWriting && 'Writing your words…'}
          {isWriting && isAnswering && ' Slower during an answer.'}
        </span>
      )}
      <span className={`flex-1 ${wave ? 'min-w-12' : ''}`}>{wave}</span>
      {!isWriting && (
        <select
          aria-label="Language that you speak"
          value={language}
          onChange={({ target }) => setLanguage(target.value as SpokenLanguage)}
          className="min-h-9 min-w-14 truncate rounded-lg border border-line bg-side px-1.5"
        >
          {Object.entries(LANGUAGES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        onClick={onCancel}
        className="flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-1.5 text-soft hover:bg-white/7 hover:text-ink"
      >
        <X className="size-4" aria-hidden="true" />
        Cancel
      </button>
    </>
  );
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
