import { ArrowUp, Check, Mic, Square } from 'lucide-react';
import {
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { SpeechBar } from '../speech/SpeechBar';
import { prepareToRead } from '../speech/use-listen';
import { voiceLevel } from '../speech/voice-level';
import { insert, useSpeech } from '../speech/use-speech';
import { VoiceWave } from '../../components/VoiceWave';
import { useLinger } from '../../shared/use-linger';

interface MessageBoxProps {
  text: string;
  onTextChange: (text: string) => void;
  /** While true you can write, but not send. */
  isBusy: boolean;
  onSend: (content: string) => void | Promise<void>;
  /** Given while an answer can be stopped. "Send" then becomes "Stop". */
  onStop?: () => void;
  isStopping?: boolean;
  /** Lets the page put the cursor in the box. */
  ref?: Ref<HTMLTextAreaElement>;
  /** The public demo has no microphone. */
  canSpeak?: boolean;
  /** What stands in the top row while nobody speaks. */
  picker?: ReactNode;
}

const MOST_LETTERS = 8000;
const FADE_MS = 180;

const ROUND =
  'flex size-11 shrink-0 items-center justify-center rounded-full transition-[filter,opacity] disabled:opacity-45 aria-disabled:opacity-45';

/** Where you write. Enter sends, Shift+Enter starts a new line. */
export function MessageBox(props: MessageBoxProps) {
  const { text, onTextChange, isBusy, onSend, onStop, isStopping } = props;
  const { canSpeak = true } = props;
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(props.ref, () => box.current!);

  const speech = useSpeech((words) => {
    const field = box.current;
    if (!field) return;
    const before = field.value.slice(0, field.selectionStart);
    const after = field.value.slice(field.selectionEnd);
    const next = insert(before, words, after, MOST_LETTERS);
    onTextChange(next.text);
    if (next.isCut) {
      speech.setProblem('The message is full, so the end of what you said is missing.');
    }
    // After React has changed the field. The person can go on writing there.
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(next.cursor, next.cursor);
    });
  });
  const { step } = speech.state;
  const isSpeaking = step !== 'idle';
  const speakButton = useRef<HTMLButtonElement>(null);

  // The wave stands where the text would be, or in the top row if there is text already.
  const isVoice = step === 'recording' || step === 'writing';
  const isWaveThere = useLinger(isVoice, FADE_MS);
  const [isInLine, setIsInLine] = useState(true);
  // While it fades away it stays where it is, and new words wait for it.
  if (isVoice && isInLine !== (text === '')) setIsInLine(text === '');
  const isWaveInLine = isWaveThere && isInLine;
  const wave = isWaveThere && (
    <VoiceWave
      mode={step === 'writing' ? 'writing' : 'speaking'}
      level={voiceLevel}
      className={`w-full transition-opacity duration-150 starting:opacity-0 ${isInLine ? 'h-10' : 'h-8'} ${isVoice ? '' : 'opacity-0'}`}
    />
  );
  // While somebody speaks, Enter must not send a half message.
  const canSend = !isBusy && !isSpeaking && text.trim() !== '';

  async function send() {
    if (!canSend) return;
    prepareToRead();
    try {
      await onSend(text.trim());
      onTextChange('');
    } catch {
      // The page shows the reason. Here we only keep the text, so nothing is lost.
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  function sendOnEnter(event: KeyboardEvent) {
    // While someone picks a character, as in Japanese, Enter confirms that choice.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send();
  }

  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !isSpeaking) return;
    event.preventDefault();
    cancelSpeech();
  }

  function cancelSpeech() {
    speech.cancel();
    speakButton.current?.focus(); // The Cancel button goes away.
  }

  const form = (
    <form
      onSubmit={submit}
      onKeyDown={cancelOnEscape}
      className="glass-float flex w-full flex-wrap items-end gap-2 rounded-[1.6rem] p-2 transition-[border-color,box-shadow] focus-within:border-electric/70 focus-within:shadow-[0_0_0_4px_rgb(91_149_255/0.14)]"
    >
      {/* Always there, so that the box does not grow when somebody speaks. */}
      {(canSpeak || props.picker) && (
        <div className="flex h-9 w-full items-center gap-2 px-3 text-sm empty:hidden">
          {isSpeaking ? (
            <SpeechBar
              speech={speech}
              isAnswering={isBusy}
              onCancel={cancelSpeech}
              wave={!isInLine && wave}
            />
          ) : (
            <>
              {props.picker}
              {/* For people without files, who have no picker. */}
              {canSpeak && (
                <span className="hidden text-soft only:block">
                  Type, or press the microphone and speak
                </span>
              )}
            </>
          )}
        </div>
      )}
      <div className="relative flex min-w-0 flex-1">
        <textarea
          ref={box}
          aria-label="Message"
          placeholder={isWaveInLine ? '' : 'Ask Nexora anything'}
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={sendOnEnter}
          maxLength={MOST_LETTERS}
          rows={1}
          enterKeyHint="send"
          className={`field-sizing-content max-h-48 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-[1.05rem] leading-relaxed outline-none placeholder:text-soft transition-opacity duration-150 ${isWaveInLine && text ? 'opacity-0' : ''}`}
        />
        {isWaveInLine && (
          <div className="pointer-events-none absolute inset-0 flex items-center px-3">
            {wave}
          </div>
        )}
      </div>
      {canSpeak && (
        // One button for both, so that the keyboard stays on it.
        <button
          ref={speakButton}
          type="button"
          onClick={() => {
            if (step === 'recording') speech.finish();
            if (step === 'idle') void speech.start();
          }}
          // Not `disabled`: the browser would take the keyboard away from it.
          aria-disabled={step === 'starting' || step === 'writing'}
          aria-label={step === 'recording' ? 'Stop recording' : 'Speak'}
          title={step === 'recording' ? 'Stop recording' : 'Speak'}
          className={`${ROUND} ${step === 'recording' ? 'bg-electric text-void' : 'text-soft hover:bg-white/7 hover:text-ink'}`}
        >
          {step === 'recording' ? (
            <Check className="size-5" aria-hidden="true" />
          ) : (
            <Mic className="size-5" aria-hidden="true" />
          )}
        </button>
      )}
      {/* With their own keys, the focus does not jump from Send to Stop. */}
      {isBusy && onStop ? (
        <button
          key="stop"
          type="button"
          onClick={() => onStop()}
          disabled={isStopping}
          aria-label="Stop"
          title="Stop"
          className={`${ROUND} bg-white text-void`}
        >
          <Square className="size-3.5 fill-current" aria-hidden="true" />
        </button>
      ) : (
        <button
          key="send"
          type="submit"
          disabled={!canSend}
          aria-label="Send"
          title="Send"
          className={`${ROUND} bg-linear-to-br from-[#3568e6] to-[#6a62f2] text-white hover:brightness-110`}
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      )}
    </form>
  );
  return (
    <>
      {speech.problem && (
        <p role="alert" className="pb-2 text-center text-sm text-bad">
          {speech.problem}
        </p>
      )}
      {form}
    </>
  );
}
