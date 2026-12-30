import type { Message, Source, ToolUse } from '@assistant/contracts';
import { LINK } from '../../components/controls';
import { Answer, Question } from './Bubble';
import { EditMessage } from './EditMessage';
import type { NewMessage } from './new-message';
import { useStickToBottom } from './use-stick-to-bottom';

interface MessageListProps {
  chatId: string;
  messages: Message[];
  /** Sent from this page, but not confirmed by the server yet. */
  unsaved?: NewMessage;
  /** A new value goes to the bottom, wherever you were reading. */
  jump: unknown;
  /** The answer that is being written: what there is so far, or a note without text. */
  progress?: { text: string; tools: ToolUse[]; sources: Source[]; note?: string };
  failure?: { reason: string; retry: () => void };
  /** The message that is being changed. */
  editing?: { id: string; isBusy: boolean; error?: string };
  onEdit: (id: string | undefined) => void;
  onSaveEdit: (id: string, content: string) => void;
  onRegenerate: (answer: Message) => void;
  /** Questions to show in an answer, and what a click on one does. */
  suggestFor?: (answer: Message) => string[];
  onSuggestion: (question: string) => void;
  /** The public demo has no voice. */
  canSpeak?: boolean;
  /** While an answer is being written, nothing can be changed. */
  canChange: boolean;
}

/** The messages of one chat, newest at the bottom. */
export function MessageList(props: MessageListProps) {
  const { chatId, messages, unsaved, jump, progress, failure, editing, canChange } =
    props;
  const newest = messages.at(-1);
  const content = `${newest?.id} ${newest?.createdAt} ${progress?.note} ${progress?.text} ${progress?.tools.length} ${failure?.reason}`;
  const { box, onScroll } = useStickToBottom(content, jump);

  function show(message: Message, index: number) {
    const { id, role } = message;
    if (role === 'assistant') {
      const isLast = message === newest && !unsaved;
      return (
        <Answer
          key={id}
          {...message}
          listen={props.canSpeak === false ? undefined : { chatId, messageId: id }}
          savedAs={canChange ? { chatId, messageId: id } : undefined}
          suggestions={
            props.suggestFor && {
              questions: props.suggestFor(message),
              onChoose: canChange ? props.onSuggestion : undefined,
            }
          }
          onRegenerate={
            canChange && isLast ? () => props.onRegenerate(message) : undefined
          }
        />
      );
    }
    if (editing?.id === id) {
      return (
        <EditMessage
          key={id}
          content={message.content}
          laterMessages={messages.length - index - 1}
          isBusy={editing.isBusy}
          error={editing.error}
          onSave={(text) => props.onSaveEdit(id, text)}
          onCancel={() => props.onEdit(undefined)}
        />
      );
    }
    return (
      <Question
        key={id}
        content={message.content}
        documents={message.documents}
        receipt={message.receipt}
        onEdit={canChange ? () => props.onEdit(id) : undefined}
      />
    );
  }

  return (
    <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-7">
        {messages.map(show)}
        {unsaved && <Question {...unsaved} />}

        {progress && (progress.text || progress.tools.length > 0) && (
          <Answer
            content={progress.text}
            tools={progress.tools}
            sources={progress.sources}
            isLive
          />
        )}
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
