import type { Message, SendMessage } from '@assistant/contracts';
import { useStickToBottom } from './use-stick-to-bottom';

interface MessageListProps {
  messages: Message[];
  /** Sent from this page, but not confirmed by the server yet. */
  unsaved?: SendMessage;
  /** Sending a message always goes to the bottom, wherever you were reading. */
  lastSentId?: string;
  /** The answer that is being written: its text so far, or a note while there is none. */
  progress?: { text: string; note?: string };
  failure?: { reason: string; retry: () => void };
}

/** The messages of one chat, newest at the bottom. */
export function MessageList({
  messages,
  unsaved,
  lastSentId,
  progress,
  failure,
}: MessageListProps) {
  const newest = messages.at(-1);
  const content = `${newest?.id} ${progress?.note} ${progress?.text} ${failure?.reason}`;
  const { box, onScroll } = useStickToBottom(content, lastSentId);

  return (
    <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        {messages.map(({ id, ...message }) => (
          <Bubble key={id} {...message} />
        ))}
        {unsaved && <Bubble role="user" content={unsaved.content} />}

        {progress?.text && <Bubble role="assistant" content={progress.text} />}
        {progress?.note && (
          <p role="status" className="text-muted motion-safe:animate-pulse">
            {progress.note}
          </p>
        )}
        {failure && (
          <div role="alert" className="self-end text-right text-sm">
            <p className="text-bad">{failure.reason}</p>
            <button
              type="button"
              onClick={failure.retry}
              className="mt-1 cursor-pointer font-medium text-accent hover:underline"
            >
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

type BubbleProps = Pick<Message, 'role' | 'content'> &
  Partial<Pick<Message, 'isCutOff' | 'isStopped'>>;

function Bubble({ role, content, isCutOff, isStopped }: BubbleProps) {
  const isUser = role === 'user';
  return (
    <article
      aria-label={isUser ? 'You' : 'Nexora'}
      className={isUser ? 'max-w-[85%] self-end' : 'max-w-full'}
    >
      {/* Plain text: React never treats it as HTML, whatever the AI writes. */}
      <p
        className={`break-words whitespace-pre-wrap ${isUser ? 'rounded-2xl border border-line bg-panel px-4 py-2.5' : 'leading-relaxed'}`}
      >
        {content}
      </p>
      {isStopped && <p className="mt-2 text-sm text-muted">You stopped this answer.</p>}
      {isCutOff && (
        <p className="mt-2 text-sm text-muted">
          This answer reached its length limit. Write “continue” to get more.
        </p>
      )}
    </article>
  );
}
