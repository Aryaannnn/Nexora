import { ArrowUp, Check, Mic, Square } from 'lucide-react';
import {
  useImperativeHandle,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type Ref,
} from 'react';
import { SpeechBar } from '../speech/SpeechBar';
import { insert, useSpeech } from '../speech/use-speech';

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
}

const MOST_LETTERS = 8000;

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
  // While somebody speaks, Enter must not send a half message.
  const canSend = !isBusy && !isSpeaking && text.trim() !== '';

  async function send() {
    if (!canSend) return;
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
    speech.cancel();
  }

  const form = (
    <form
      onSubmit={submit}
      onKeyDown={cancelOnEscape}
      className="glass-float flex w-full flex-wrap items-end gap-2 rounded-[1.6rem] p-2 transition-[border-color,box-shadow] focus-within:border-electric/70 focus-within:shadow-[0_0_0_4px_rgb(91_149_255/0.14)]"
    >
      <SpeechBar speech={speech} isAnswering={isBusy} />
      <textarea
        ref={box}
        aria-label="Message"
        placeholder="Ask Nexora anything"
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={sendOnEnter}
        maxLength={MOST_LETTERS}
        rows={1}
        enterKeyHint="send"
        className="field-sizing-content max-h-48 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-[1.05rem] leading-relaxed outline-none placeholder:text-soft"
      />
      {canSpeak && (
        // One button for both, so that the keyboard stays on it.
        <button
          type="button"
          onClick={() => {
            if (step === 'recording') speech.finish();
            if (step === 'idle') void speech.start();
          }}
          // Not `disabled`: the browser would take the keyboard away from it.
          aria-disabled={step === 'starting' || step === 'writing'}
          aria-label={step === 'recording' ? 'Stop recording' : 'Speak'}
          title={step === 'recording' ? 'Stop recording' : 'Speak'}
          className={`${ROUND} ${step === 'recording' ? 'bg-bad text-void' : 'text-soft hover:bg-white/7 hover:text-ink'}`}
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
