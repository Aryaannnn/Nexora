import type { Message, Source, ToolUse } from '@assistant/contracts';
import { Pencil, RotateCcw } from 'lucide-react';
import type { ComponentProps } from 'react';
import { IconButton } from '../../components/controls';
import { ICON_URL } from '../../components/icon-url';
import { Orb } from '../../components/Orb';
import { Receipt } from '../receipts/Receipt';
import { STATES } from '../receipts/states';
import { ListenButton } from '../speech/ListenButton';
import { useListen, type AnswerPlace } from '../speech/use-listen';
import { voiceLevel } from '../speech/voice-level';
import { CopyButton } from './CopyButton';
import { ChosenDocuments } from './DocumentPicker';
import { GivenMemories } from './GivenMemories';
import { Markdown } from './Markdown';
import { Sources } from './Sources';
import { ToolCard } from './ToolCard';

interface BubbleProps
  extends
    Pick<Message, 'content'>,
    Partial<
      Pick<Message, 'isCutOff' | 'isStopped' | 'receipt' | 'memories' | 'createdAt'>
    > {
  /** Missing while it is not possible. Then there is no button. */
  onEdit?: () => void;
  documents?: string;
}

/** What the person wrote. Plain text, exactly as they typed it. */
export function Question({ content, onEdit, documents, receipt }: BubbleProps) {
  return (
    <article
      aria-label="You"
      className="group flex max-w-[86%] flex-col items-end gap-1 self-end"
    >
      <p className="rounded-3xl rounded-br-lg border border-[#7fa8ff]/25 bg-linear-to-br from-[#2a4fb4]/75 to-[#3b3a9c]/70 px-5 py-3 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
        {content}
      </p>
      {documents && documents !== 'auto' && <ChosenDocuments choice={documents} />}
      {/* With a mouse, the buttons wait until you point at the message. */}
      <div className="flex transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-within:opacity-100">
        {onEdit && (
          <IconButton icon={Pencil} label="Edit message" size="small" onClick={onEdit} />
        )}
        <CopyButton label="Copy message" getText={() => content} />
      </div>
      {receipt && (
        <div className="flex flex-wrap items-center justify-end text-sm text-soft">
          One try gave no answer.
          <Receipt receipt={receipt} />
        </div>
      )}
    </article>
  );
}

interface AnswerProps extends Omit<BubbleProps, 'onEdit' | 'documents'> {
  tools: ToolUse[];
  sources: Source[];
  /** True while its text is still growing. */
  isLive?: boolean;
  /** Given only for the last answer, while nothing else is being written. */
  onRegenerate?: () => void;
  /** Where the voice finds this answer. Missing where there is no voice. */
  listen?: AnswerPlace;
  /** Where this answer is saved. Missing while its cards cannot be changed. */
  savedAs?: { chatId: string; messageId: string };
  /** Questions that can be asked with a click. Only the public demo has them. */
  suggestions?: Suggestions;
}

export interface Suggestions {
  questions: string[];
  /** Missing while an answer is being written. */
  onChoose?: (question: string) => void;
}

/** What Nexora wrote, with its formatting. */
export function Answer(props: AnswerProps) {
  const { content, tools, sources, isCutOff, isStopped, isLive, receipt } = props;
  const { onRegenerate, savedAs, suggestions, memories, createdAt, listen } = props;
  // About the person, not about the question, so they come after the answer.
  const isExtra = ({ name }: ToolUse) =>
    name === 'suggest_memory' || name === 'memory_page';
  const before = tools.filter((tool) => !isExtra(tool));
  const after = tools.filter(isExtra);
  const show = (tool: ToolUse) => (
    <ToolCard
      key={tool.id}
      tool={tool}
      place={savedAs && { ...savedAs, toolId: tool.id }}
    />
  );
  const searches = tools.flatMap(({ search }) => search ?? []);
  const hasReadFiles = searches.some(({ places }) => places > 0);
  // A draft or a plan is a whole answer, and a cut-off one explains itself.
  const needsNoText = tools.some(
    ({ name, email, plan }) => email || plan || name === 'unfinished',
  );
  return (
    <article aria-label="Nexora" className="flex max-w-full gap-4">
      <Face messageId={listen?.messageId} tone={receipt && STATES[receipt.state].tone} />
      <div className="min-w-0 flex-1 sm:pt-0.5">
        {before.length > 0 && (
          <div className="mb-3 flex flex-col gap-2">{before.map(show)}</div>
        )}
        {content && (
          // A document could make the AI write a link that gives something away.
          <Markdown text={content} sources={sources} hasLinks={!hasReadFiles} />
        )}
        {suggestions && suggestions.questions.length > 0 && (
          <SuggestedQuestions {...suggestions} />
        )}
        {!content && !isLive && !isStopped && !needsNoText && (
          <p className="text-soft">
            Nexora could not finish this answer. What the card says is saved.
          </p>
        )}
        {sources.length > 0 && <Sources sources={sources} />}
        {searches.length > 0 &&
          sources.length === 0 &&
          !(isLive || isStopped || needsNoText) && (
            <p className="mt-3 text-sm text-warn">
              This answer has no source in your documents.
            </p>
          )}
        {after.length > 0 && (
          <div className="mt-3 flex flex-col gap-2">{after.map(show)}</div>
        )}
        {memories && memories.length > 0 && createdAt && (
          <GivenMemories ids={memories} answeredAt={createdAt} />
        )}
        {isStopped && <p className="mt-2 text-sm text-warn">You stopped this answer.</p>}
        {isCutOff && (
          <p className="mt-2 text-sm text-soft">
            This answer reached its length limit. Write “continue” to get more.
          </p>
        )}
        {!isLive && (
          <div className="mt-1.5 -ml-2 flex flex-wrap items-center">
            {content && <CopyButton label="Copy answer" getText={() => content} />}
            {onRegenerate && (
              <IconButton
                icon={RotateCcw}
                label="Write this answer again"
                size="small"
                onClick={onRegenerate}
              />
            )}
            {receipt ? (
              <Receipt receipt={receipt} />
            ) : (
              <span className="px-2 text-sm text-soft" title="It is older than receipts.">
                No receipt
              </span>
            )}
            {content && listen && <ListenButton place={listen} />}
          </div>
        )}
      </div>
    </article>
  );
}

/** The sign next to an answer. It becomes a small orb while the answer is read aloud. */
function Face(props: { messageId?: string; tone?: ComponentProps<typeof Orb>['tone'] }) {
  const isRead = useListen(
    ({ step, messageId }) => step !== 'idle' && messageId === props.messageId,
  );
  return (
    <div className="relative hidden size-8 shrink-0 sm:block">
      {isRead ? (
        // Its glow needs room, so the drawing is larger than the ball.
        <Orb
          tone={props.tone}
          mood="awake"
          voice={voiceLevel}
          className="absolute! -inset-3"
        />
      ) : (
        <img src={ICON_URL} alt="" className="size-8" />
      )}
    </div>
  );
}

function SuggestedQuestions({ questions, onChoose }: Suggestions) {
  return (
    <ul
      aria-label="Questions to ask"
      className="mt-3 mb-2 flex flex-col items-start gap-2"
    >
      {questions.map((question) => (
        <li key={question}>
          <button
            type="button"
            disabled={!onChoose}
            onClick={() => onChoose?.(question)}
            className="glass min-h-11 rounded-xl px-4 py-2 text-left transition-colors hover:border-electric/60 disabled:opacity-50"
          >
            {question}
          </button>
        </li>
      ))}
    </ul>
  );
}
