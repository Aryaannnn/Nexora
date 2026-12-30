import type { Memory } from '@assistant/contracts';
import { Download, Info, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Choice, IconButton, SearchField } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { messageFor } from '../../shared/http';
import { DeleteAllDialog, DeleteDialog } from './DeleteDialogs';
import { MemoryForm } from './MemoryForm';
import { MAX_MEMORIES, TYPES } from './types';
import {
  useChangeMemory,
  useDownloadMemories,
  useMemories,
  useMemorySettings,
  useSwitchMemory,
} from './use-memories';

const FILTERS = { all: 'All', ...TYPES };
const DOTS: Record<Memory['type'], string> = {
  'about-me': 'bg-violet',
  preference: 'bg-cyan',
  goal: 'bg-good',
  project: 'bg-electric',
};

type OpenDialog =
  { kind: 'add' | 'delete-all' } | { kind: 'edit' | 'delete'; memory: Memory };

/** The public demo has a note of its own. */
export function MemoryPage({ note }: { note?: ReactNode }) {
  const memories = useMemories();
  const settings = useMemorySettings();
  const download = useDownloadMemories();
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<OpenDialog>();
  const [params] = useSearchParams();
  const close = () => setDialog(undefined);

  const isOn = settings.data?.isOn;
  const all = memories.data ?? [];
  // Only here in the page. The words of a search are not sent anywhere.
  const wanted = search.trim().toLowerCase();
  const shown = all.filter(
    ({ text, type }) =>
      (filter === 'all' || type === filter) && text.toLowerCase().includes(wanted),
  );
  const error = memories.error ?? settings.error;

  function showAdded() {
    close();
    setSearch(''); // The new one must not be hidden.
    setFilter('all');
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-7 sm:px-8 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className="text-[1.9rem] leading-tight font-semibold tracking-tight">
            Memory
          </h1>
          <p className="mt-1.5 text-soft">
            Short facts about you. Only you can add, change or delete them.
          </p>
        </div>
        <Button
          kind="primary"
          icon={Plus}
          disabled={!isOn}
          onClick={() => setDialog({ kind: 'add' })}
        >
          Add memory
        </Button>
      </header>

      <p className="mt-6 flex items-start gap-3 rounded-2xl border border-line px-4 py-3.5 text-soft">
        <Info className="mt-0.5 size-5 shrink-0 text-electric" aria-hidden="true" />
        <span>
          <strong className="font-medium text-ink">
            Nexora can use these in its answers.
          </strong>{' '}
          For each question it gets at most 8, never a paused one, and the answer shows
          which. It may suggest a new one, but only you can save it. If you delete a
          memory, it also disappears from cards and links in old chats. The text of old
          answers stays, even if it mentions the memory.
        </span>
      </p>

      {note}
      {isOn !== undefined && <MemorySwitch isOn={isOn} />}

      {error && (
        <div role="alert" className="mt-6">
          <p className="text-bad">{messageFor(error)}</p>
          <Button
            className="mt-3"
            onClick={() => {
              void memories.refetch();
              void settings.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {memories.isPending && <p className="py-8 text-soft">Loading your memories…</p>}

      {all.length > 0 && (
        <div className="mt-6 flex flex-col gap-3">
          <SearchField label="Search memories" value={search} onChange={setSearch} />
          <Choice label="Show" options={FILTERS} value={filter} onChange={setFilter} />
        </div>
      )}
      {memories.data && shown.length === 0 && (
        <p className="py-8 text-soft">
          {all.length === 0
            ? 'Nothing is saved.'
            : 'No memory matches. Try another word or type.'}
        </p>
      )}
      <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        {shown.map((memory) => (
          <MemoryCard
            key={memory.id}
            memory={memory}
            isOn={isOn === true}
            isMarked={memory.id === params.get('show')}
            onEdit={() => setDialog({ kind: 'edit', memory })}
            onDelete={() => setDialog({ kind: 'delete', memory })}
          />
        ))}
      </ul>

      {all.length > 0 && (
        <footer className="mt-8 border-t border-line pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <p className="mr-auto text-soft">
              {all.length} of {MAX_MEMORIES} memories
            </p>
            <Button
              icon={Download}
              disabled={download.isPending}
              onClick={() => download.mutate()}
            >
              Download
            </Button>
            <Button
              kind="danger"
              icon={Trash2}
              onClick={() => setDialog({ kind: 'delete-all' })}
            >
              Delete all
            </Button>
          </div>
          {download.error && (
            <p role="alert" className="mt-2 text-sm text-bad">
              {messageFor(download.error)}
            </p>
          )}
          <p className="mt-3 text-sm text-soft">
            The limit keeps the list short enough to check yourself. The download is a
            readable file and is not encrypted. Deleting here does not delete files that
            you downloaded.
          </p>
        </footer>
      )}

      {dialog?.kind === 'add' && (
        <Dialog title="Add memory" onClose={close}>
          <MemoryForm onDone={showAdded} />
        </Dialog>
      )}
      {dialog?.kind === 'edit' && (
        <Dialog title="Edit memory" onClose={close}>
          <MemoryForm memory={dialog.memory} onDone={close} />
        </Dialog>
      )}
      {dialog?.kind === 'delete' && (
        <DeleteDialog memory={dialog.memory} onClose={close} />
      )}
      {dialog?.kind === 'delete-all' && (
        <DeleteAllDialog count={all.length} onClose={close} />
      )}
    </div>
  );
}

function MemorySwitch({ isOn }: { isOn: boolean }) {
  const change = useSwitchMemory();
  return (
    <section className="glass mt-4 rounded-2xl px-4 py-3.5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <h2 id="memory-switch" className="font-medium">
            Memory is {isOn ? 'on' : 'off'}
          </h2>
          <p className="mt-0.5 text-sm text-soft">
            {isOn
              ? 'Turn it off to stop everything at once.'
              : 'Nexora gets no memories, and nothing can be added or changed. You can still read, download and delete.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label="Memory"
          disabled={change.isPending}
          onClick={() => change.mutate(!isOn)}
          className="flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-50"
        >
          <span
            className={`flex h-7 w-12 items-center rounded-full border p-0.5 transition-colors ${
              isOn ? 'border-good bg-good/30' : 'border-line-bright bg-white/5'
            }`}
          >
            <span
              className={`size-5.5 rounded-full transition-transform ${
                isOn ? 'translate-x-5 bg-good' : 'bg-soft'
              }`}
            />
          </span>
        </button>
      </div>
      {change.error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {messageFor(change.error)}
        </p>
      )}
    </section>
  );
}

function MemoryCard(props: {
  memory: Memory;
  isOn: boolean;
  /** True if a link in a chat led here. */
  isMarked: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { memory, isOn, isMarked, onEdit, onDelete } = props;
  const { id, text, type, isPaused, createdAt, changedAt } = memory;
  const change = useChangeMemory();
  const place = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (isMarked) place.current?.scrollIntoView?.({ block: 'center' });
  }, [isMarked]);

  return (
    <li
      ref={place}
      aria-current={isMarked || undefined}
      className={`glass flex flex-col rounded-2xl p-4 ${isPaused ? 'border-dashed!' : ''} ${isMarked ? 'border-cyan!' : ''}`}
    >
      <p
        className={`flex-1 text-[1.05rem] leading-snug [overflow-wrap:anywhere] whitespace-pre-line ${isPaused ? 'text-soft' : ''}`}
      >
        {text}
      </p>
      <p className="mt-3 text-sm text-soft">
        <span className={`mr-2 inline-block size-2 rounded-full ${DOTS[type]}`} />
        {TYPES[type]}
        {isPaused && <span className="text-warn"> · Paused</span>}
      </p>
      <div className="mt-1 -mr-1.5 -mb-1.5 flex items-end">
        <p className="min-w-0 flex-1 pb-2 text-sm text-soft">
          Added <Day date={createdAt} />
          {changedAt && (
            <>
              , changed <Day date={changedAt} />
            </>
          )}
        </p>
        {isOn && (
          <>
            <IconButton
              icon={isPaused ? Play : Pause}
              size="small"
              label={`${isPaused ? 'Resume' : 'Pause'}: ${text}`}
              onClick={() => {
                if (!change.isPending) change.mutate({ id, isPaused: !isPaused });
              }}
            />
            <IconButton
              icon={Pencil}
              size="small"
              label={`Edit: ${text}`}
              onClick={onEdit}
            />
          </>
        )}
        <IconButton
          icon={Trash2}
          size="small"
          label={`Delete: ${text}`}
          onClick={onDelete}
        />
      </div>
      {change.error && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {messageFor(change.error)}
        </p>
      )}
    </li>
  );
}

const SHORT = { day: 'numeric', month: 'short', year: 'numeric' } as const;

/** The day. The exact time appears under the mouse pointer. */
function Day({ date }: { date: string }) {
  const when = new Date(date);
  return (
    <time dateTime={date} title={when.toLocaleString('en-GB')}>
      {when.toLocaleDateString('en-GB', SHORT)}
    </time>
  );
}
