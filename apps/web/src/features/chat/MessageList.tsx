import type { Message, SendMessage } from '@assistant/contracts';
import { useEffect, useRef } from 'react';

interface MessageListProps {
  messages: Message[];
  /** Sent from this page, but not confirmed by the server yet. */
  unsaved?: SendMessage;
  isWaiting: boolean;
  failure?: { reason: string; retry: () => void };
}

/** The messages of one chat, newest at the bottom. */
export function MessageList({ messages, unsaved, isWaiting, failure }: MessageListProps) {
  const end = useRef<HTMLDivElement>(null);
  const count = messages.length + (unsaved ? 1 : 0);
  const hasFailed = failure !== undefined;

  // Keep the newest message in view.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [count, isWaiting, hasFailed]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        {messages.map(({ id, role, content, isCutOff }) => (
          <Bubble key={id} role={role} content={content} isCutOff={isCutOff} />
        ))}
        {unsaved && <Bubble role="user" content={unsaved.content} />}

        {isWaiting && (
          <p role="status" className="text-muted motion-safe:animate-pulse">
            Nexora is writing an answer. This can take a few minutes.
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
        <div ref={end} />
      </div>
    </div>
  );
}

type BubbleProps = Pick<Message, 'role' | 'content'> & { isCutOff?: boolean };

function Bubble({ role, content, isCutOff }: BubbleProps) {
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
      {isCutOff && (
        <p className="mt-2 text-sm text-muted">
          This answer reached its length limit. Write “continue” to get more.
        </p>
      )}
    </article>
  );
}
