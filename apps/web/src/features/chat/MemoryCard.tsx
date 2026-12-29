import type { MemoryCard as Card } from '@assistant/contracts';
import { Bookmark, Pencil } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, Choice, LINK } from '../../components/controls';
import { messageFor } from '../../shared/http';
import { linkTo, MAX_LENGTH, TYPES } from '../memory/types';
import { useMemories } from '../memory/use-memories';
import { useCardAction, type CardPlace } from './use-cards';

const PROBLEMS: Record<NonNullable<Card['problem']>, string> = {
  secret:
    'This looks like a password, a key or a card number, so Nexora does not offer to save it. Keep secrets in a password manager.',
  known: 'This is in your memories already.',
  off: 'Memory is off, so nothing can be saved. You can turn it on, on the Memory page.',
  full: 'You have no room for more memories. Delete one first.',
  'too-long': `This is longer than ${MAX_LENGTH} characters. Write one short fact on the Memory page.`,
};

interface MemoryCardProps {
  card: Card;
  /** Missing while an answer is being written. Then nothing can be chosen yet. */
  place?: CardPlace;
}

/** A suggested memory. It is saved only when the person presses the button. */
export function MemoryCard({ card, place }: MemoryCardProps) {
  if (card.status === 'waiting') return <WaitingCard card={card} place={place} />;
  if (card.status === 'saved' && card.memoryId) return <SavedCard id={card.memoryId} />;
  return (
    <Frame status={card.status === 'refused' ? 'Not possible' : ENDED[card.status]}>
      {card.problem && (
        <p className="mt-2 text-soft">
          {PROBLEMS[card.problem]}{' '}
          <Link
            to={card.memoryId ? linkTo(card.memoryId) : '/memory'}
            className={`${LINK} underline`}
          >
            Open Memory
          </Link>
        </p>
      )}
    </Frame>
  );
}

const ENDED = { saved: 'Saved', declined: 'Not saved', deleted: 'Deleted' };

function Frame(props: { status: string; colour?: string; children?: ReactNode }) {
  const { status, colour = 'text-soft', children } = props;
  return (
    <section
      aria-label="Suggested memory"
      className="glass w-full max-w-xl rounded-2xl p-4 text-sm"
    >
      <div className="flex items-center gap-3">
        <Bookmark className="size-4 shrink-0 text-cyan" aria-hidden="true" />
        <h3 className="font-medium">Memory</h3>
        <span role="status" className={`ml-auto shrink-0 ${colour}`}>
          {status}
        </span>
      </div>
      {children}
    </section>
  );
}

/** The text is looked up now. The chat keeps no copy, so deleting a memory is real. */
function SavedCard({ id }: { id: string }) {
  const { data } = useMemories();
  const memory = data?.find((one) => one.id === id);
  if (data && !memory) return <Frame status={ENDED.deleted} />;
  return (
    <Frame status={ENDED.saved} colour="text-good">
      {memory && <p className="mt-2 [overflow-wrap:anywhere]">{memory.text}</p>}
      <Link to={linkTo(id)} className={`mt-2 inline-block ${LINK} underline`}>
        Open Memory
      </Link>
    </Frame>
  );
}

function WaitingCard({ card, place }: MemoryCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [text, setText] = useState(card.text);
  const [type, setType] = useState(card.type);
  const answer = useCardAction(place);
  const isBlocked = !place || answer.isPending;

  const choose = (
    choice: 'save' | 'decline',
    words = { text: card.text, type: card.type },
  ) =>
    card.memoryId &&
    answer.mutate({
      kind: 'answer-memory',
      answer: { choice, memoryId: card.memoryId, ...words },
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    choose('save', { text: text.trim(), type });
  }

  return (
    <Frame status="Not saved yet" colour="text-warn">
      <p className="mt-2 text-soft">Should Nexora remember this for later chats?</p>
      {isEditing ? (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <textarea
            autoFocus
            required
            rows={3}
            aria-label="Memory"
            maxLength={MAX_LENGTH}
            value={text}
            onChange={({ target }) => setText(target.value)}
            className="field resize-none"
          />
          <Choice label="Type" options={TYPES} value={type} onChange={setType} />
          <Problem error={answer.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" kind="primary" disabled={isBlocked || !text.trim()}>
              Save
            </Button>
            <Button onClick={() => setIsEditing(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          {/* Plain text. Our code copied it from the person's own message. */}
          <p className="mt-2 text-base [overflow-wrap:anywhere]">{card.text}</p>
          <p className="mt-1 text-soft">{TYPES[card.type]}</p>
          <Problem error={answer.error} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button kind="primary" disabled={isBlocked} onClick={() => choose('save')}>
              Save
            </Button>
            <Button
              icon={Pencil}
              disabled={isBlocked}
              onClick={() => {
                answer.reset();
                setText(card.text);
                setType(card.type);
                setIsEditing(true);
              }}
            >
              Edit
            </Button>
            <Button disabled={isBlocked} onClick={() => choose('decline')}>
              No thanks
            </Button>
          </div>
        </>
      )}
    </Frame>
  );
}

const Problem = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="mt-2 text-bad">
      {messageFor(error)}
    </p>
  );

/** After "Forget …". Nexora itself cannot delete a memory. */
export function MemoryPageLink() {
  return (
    <p className="w-fit rounded-2xl border border-line bg-white/4 px-4 py-2.5 text-sm">
      Nothing was deleted. Only you can do that, on the{' '}
      <Link to="/memory" className={`${LINK} underline`}>
        Memory page
      </Link>
      .
    </p>
  );
}
