import { ArrowUp, Square } from 'lucide-react';
import type { FormEvent, KeyboardEvent, Ref } from 'react';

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
}

const ROUND =
  'flex size-11 shrink-0 items-center justify-center rounded-full transition-[filter,opacity] disabled:opacity-45';

/** Where you write. Enter sends, Shift+Enter starts a new line. */
export function MessageBox(props: MessageBoxProps) {
  const { text, onTextChange, isBusy, onSend, onStop, isStopping } = props;
  const canSend = !isBusy && text.trim() !== '';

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

  return (
    <form
      onSubmit={submit}
      className="glass-float flex w-full items-end gap-2 rounded-[1.6rem] p-2 transition-[border-color,box-shadow] focus-within:border-electric/70 focus-within:shadow-[0_0_0_4px_rgb(91_149_255/0.14)]"
    >
      <textarea
        ref={props.ref}
        aria-label="Message"
        placeholder="Ask Nexora anything"
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={sendOnEnter}
        maxLength={8000}
        rows={1}
        enterKeyHint="send"
        className="field-sizing-content max-h-48 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-[1.05rem] leading-relaxed outline-none placeholder:text-soft"
      />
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
}
