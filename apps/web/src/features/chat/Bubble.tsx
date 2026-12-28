import type { Message, ToolUse } from '@assistant/contracts';
import { Pencil, RotateCcw } from 'lucide-react';
import { IconButton } from '../../components/controls';
import { CopyButton } from './CopyButton';
import { Markdown } from './Markdown';
import { ToolCard } from './ToolCard';

interface BubbleProps
  extends Pick<Message, 'content'>, Partial<Pick<Message, 'isCutOff' | 'isStopped'>> {
  /** Missing while it is not possible. Then there is no button. */
  onEdit?: () => void;
}

/** What the person wrote. Plain text, exactly as they typed it. */
export function Question({ content, onEdit }: BubbleProps) {
  return (
    <article
      aria-label="You"
      className="group flex max-w-[86%] flex-col items-end gap-1 self-end"
    >
      <p className="rounded-3xl rounded-br-lg border border-[#7fa8ff]/25 bg-linear-to-br from-[#2a4fb4]/75 to-[#3b3a9c]/70 px-5 py-3 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
        {content}
      </p>
      {/* With a mouse, the buttons wait until you point at the message. */}
      <div className="flex transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-within:opacity-100">
        {onEdit && (
          <IconButton icon={Pencil} label="Edit message" size="small" onClick={onEdit} />
        )}
        <CopyButton label="Copy message" getText={() => content} />
      </div>
    </article>
  );
}

interface AnswerProps extends Omit<BubbleProps, 'onEdit'> {
  tools: ToolUse[];
  /** True while its text is still growing. */
  isLive?: boolean;
  /** Given only for the last answer, while nothing else is being written. */
  onRegenerate?: () => void;
  /** Where this answer is saved. Missing while its cards cannot be changed. */
  savedAs?: { chatId: string; messageId: string };
}

/** What Nexora wrote, with its formatting. */
export function Answer(props: AnswerProps) {
  const { content, tools, isCutOff, isStopped, isLive, onRegenerate, savedAs } = props;
  // A draft or a plan is a whole answer, and a cut-off one explains itself.
  const needsNoText = tools.some(
    ({ name, email, plan }) => email || plan || name === 'unfinished',
  );
  return (
    <article aria-label="Nexora" className="flex max-w-full gap-4">
      <img src="/icon.svg" alt="" className="hidden size-8 shrink-0 sm:block" />
      <div className="min-w-0 flex-1 sm:pt-0.5">
        {tools.length > 0 && (
          <div className="mb-3 flex flex-col gap-2">
            {tools.map((tool) => (
              <ToolCard
                key={tool.id}
                tool={tool}
                place={savedAs && { ...savedAs, toolId: tool.id }}
              />
            ))}
          </div>
        )}
        {content && <Markdown text={content} />}
        {!content && !isLive && !isStopped && !needsNoText && (
          <p className="text-soft">
            Nexora could not finish this answer. What the card says is saved.
          </p>
        )}
        {isStopped && <p className="mt-2 text-sm text-warn">You stopped this answer.</p>}
        {isCutOff && (
          <p className="mt-2 text-sm text-soft">
            This answer reached its length limit. Write “continue” to get more.
          </p>
        )}
        {!isLive && (
          <div className="mt-1.5 -ml-2 flex">
            {content && <CopyButton label="Copy answer" getText={() => content} />}
            {onRegenerate && (
              <IconButton
                icon={RotateCcw}
                label="Write this answer again"
                size="small"
                onClick={onRegenerate}
              />
            )}
          </div>
        )}
      </div>
    </article>
  );
}
