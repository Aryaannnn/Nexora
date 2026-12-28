import type { Message, SendMessage } from '@assistant/contracts';
import { LINK } from '../../components/controls';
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
      <div className="mx-auto flex max-w-3xl flex-col gap-7 px-4 py-7">
        {messages.map(({ id, ...message }) => (
          <Bubble key={id} {...message} />
        ))}
        {unsaved && <Bubble role="user" content={unsaved.content} />}

        {progress?.text && <Bubble role="assistant" content={progress.text} />}
        {progress?.note && (
          <p role="status" className="flex items-center gap-3 text-soft">
            {progress.note}
            <span className="thinking flex gap-1.5" aria-hidden="true">
              <i className="size-1.5 rounded-full bg-electric" />
              <i className="size-1.5 rounded-full bg-cyan" />
              <i className="size-1.5 rounded-full bg-violet" />
            </span>
          </p>
        )}
        {failure && (
          <div role="alert" className="self-end text-right text-sm">
            <p className="text-bad">{failure.reason}</p>
            <button type="button" onClick={failure.retry} className={`mt-1 ${LINK}`}>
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
      className={isUser ? 'max-w-[86%] self-end' : 'flex max-w-full gap-4'}
    >
      {!isUser && (
        <img src="/icon.svg" alt="" className="hidden size-8 shrink-0 sm:block" />
      )}
      <div className="min-w-0">
        {/* Plain text: React never treats it as HTML, whatever the AI writes. */}
        <p
          className={`leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap ${isUser ? 'rounded-3xl rounded-br-lg border border-[#7fa8ff]/25 bg-linear-to-br from-[#2a4fb4]/75 to-[#3b3a9c]/70 px-5 py-3' : 'sm:pt-0.5'}`}
        >
          {content}
        </p>
        {isStopped && <p className="mt-2 text-sm text-warn">You stopped this answer.</p>}
        {isCutOff && (
          <p className="mt-2 text-sm text-soft">
            This answer reached its length limit. Write “continue” to get more.
          </p>
        )}
      </div>
    </article>
  );
}
