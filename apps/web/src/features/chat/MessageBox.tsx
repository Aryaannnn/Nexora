import { useState, type FormEvent, type KeyboardEvent } from 'react';

interface MessageBoxProps {
  /** While true you can write, but not send. */
  isBusy: boolean;
  onSend: (content: string) => void | Promise<void>;
  /** Given while an answer can be stopped. "Send" then becomes "Stop". */
  onStop?: () => void;
  isStopping?: boolean;
}

/** Where you write. Enter sends, Shift+Enter starts a new line. */
export function MessageBox({ isBusy, onSend, onStop, isStopping }: MessageBoxProps) {
  const [text, setText] = useState('');
  const canSend = !isBusy && text.trim() !== '';

  async function send() {
    if (!canSend) return;
    try {
      await onSend(text.trim());
      setText('');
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
      className="mx-auto flex w-full max-w-3xl items-end gap-2 px-4 pt-2 pb-4"
    >
      <textarea
        aria-label="Message"
        placeholder="Write a message"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={sendOnEnter}
        maxLength={8000}
        rows={1}
        enterKeyHint="send"
        className="field-sizing-content max-h-48 min-w-0 flex-1 resize-none rounded-xl border border-line bg-panel px-4 py-3"
      />
      {/* With their own keys, the focus does not jump from Send to Stop. */}
      {isBusy && onStop ? (
        <button
          key="stop"
          type="button"
          onClick={() => onStop()}
          disabled={isStopping}
          className="cursor-pointer rounded-xl border border-line bg-panel px-5 py-3 font-medium transition-colors hover:bg-line/50 disabled:cursor-default disabled:opacity-50"
        >
          Stop
        </button>
      ) : (
        <button
          key="send"
          type="submit"
          disabled={!canSend}
          className="cursor-pointer rounded-xl bg-accent px-5 py-3 font-medium text-canvas transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
        >
          Send
        </button>
      )}
    </form>
  );
}
