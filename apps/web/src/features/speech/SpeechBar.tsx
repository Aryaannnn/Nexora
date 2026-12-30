import { LoaderCircle, X } from 'lucide-react';
import {
  LANGUAGES,
  WAVE_LENGTH,
  type SpokenLanguage,
  type useSpeech,
} from './use-speech';
import { MAX_SECONDS } from './microphone';

/** Above the text while somebody speaks: how loud, how long, and a way out. */
export function SpeechBar(props: {
  speech: ReturnType<typeof useSpeech>;
  /** Both need the processor, so it takes several times as long. */
  isAnswering: boolean;
}) {
  const { speech, isAnswering } = props;
  const { state, language, setLanguage, cancel } = speech;
  if (state.step === 'idle') return null;
  const isWriting = state.step === 'writing';
  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-1 text-sm">
      {/* Read aloud once for each step. The timer is not, it would never be quiet. */}
      <span role="status" className="sr-only">
        {state.step === 'recording' && 'Recording. Press the button again to stop.'}
        {isWriting && 'Writing down what you said.'}
      </span>
      {state.step === 'recording' ? (
        <>
          <span className="size-2.5 shrink-0 rounded-full bg-bad" aria-hidden="true" />
          <span className="tabular-nums">
            {clock(state.seconds)}{' '}
            <span className="text-soft">/ {clock(MAX_SECONDS)}</span>
          </span>
          <Wave levels={state.levels} />
        </>
      ) : (
        <span className="flex items-center gap-2 text-soft" aria-hidden="true">
          <LoaderCircle className="size-4 motion-safe:animate-spin" />
          {isWriting &&
            isAnswering &&
            'Writing it down. Slow, because Nexora is answering too…'}
          {isWriting && !isAnswering && 'Writing it down…'}
          {!isWriting && 'Waiting for the microphone…'}
        </span>
      )}
      <span className="ml-auto flex items-center gap-1">
        {!isWriting && (
          <select
            aria-label="Language that you speak"
            value={language}
            onChange={({ target }) => setLanguage(target.value as SpokenLanguage)}
            className="min-h-9 rounded-lg border border-line bg-side px-2"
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
          onClick={cancel}
          className="flex min-h-9 items-center gap-1 rounded-lg px-2 text-soft hover:bg-white/7 hover:text-ink"
        >
          <X className="size-4" aria-hidden="true" />
          Cancel
        </button>
      </span>
    </div>
  );
}

/** The newest sound is on the right, and older sound moves to the left. */
function Wave({ levels }: { levels: number[] }) {
  const now = levels.at(-1) ?? 0;
  return (
    <span
      role="meter"
      aria-label="Sound level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(now * 100)}
      className="flex h-6 items-center"
    >
      <span className="flex h-full items-center gap-0.5 motion-reduce:hidden">
        {Array.from({ length: WAVE_LENGTH }, (_, index) => {
          const level = levels.at(index - WAVE_LENGTH) ?? 0;
          return (
            <span
              key={index}
              className={`w-0.5 rounded-full ${level > 0.05 ? 'bg-cyan' : 'bg-white/25'}`}
              style={{ height: `${Math.round(12 + level * 88)}%` }}
            />
          );
        })}
      </span>
      {/* For people who switched off moving things: one bar that only fills. */}
      <span className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-white/12 motion-reduce:block">
        <span
          className="block h-full bg-cyan"
          style={{ width: `${Math.round(now * 100)}%` }}
        />
      </span>
    </span>
  );
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, '0')}`;
