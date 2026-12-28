import { ArrowUpRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { Button, Choice, IconButton, Page, SearchField } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { deleteMemory, keepContext, saveMemory, useApp } from '../../data/store';
import { MEMORY_KINDS, type Memory, type MemoryKind } from '../../data/types';

const BY_YOU = 'Added by you';
const FILTERS = ['All', ...MEMORY_KINDS] as const;

export function MemoryPage() {
  const memories = useApp((state) => state.memories);
  const context = useApp((state) => state.context);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<Memory>>();

  const wanted = search.trim().toLowerCase();
  const shown = memories.filter(
    ({ kind, text }) =>
      (filter === 'All' || kind === filter) && text.toLowerCase().includes(wanted),
  );

  return (
    <Page
      title="AI memory"
      intro="What Nexora knows about you, in plain words. Change or remove anything."
      action={
        <Button kind="primary" icon={Plus} onClick={() => setEditing({})}>
          Add memory
        </Button>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <section aria-labelledby="saved">
          <h2 id="saved" className="text-lg font-semibold">
            Saved memories
          </h2>
          <p className="mt-0.5 text-soft">Used in every chat, until you delete them.</p>
          <div className="mt-4 flex flex-col gap-3">
            <SearchField label="Search memories" value={search} onChange={setSearch} />
            <Choice
              label="Category"
              options={FILTERS}
              value={filter}
              onChange={setFilter}
            />
          </div>
          <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            <AnimatePresence mode="popLayout" initial={false}>
              {shown.map((memory) => (
                <motion.li
                  key={memory.id}
                  layout
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="glass flex flex-col rounded-2xl p-4"
                >
                  <p className="flex-1 text-[1.05rem] leading-snug">{memory.text}</p>
                  <div className="mt-3 -mr-1.5 -mb-1.5 flex items-center">
                    <p className="min-w-0 flex-1 truncate text-sm text-soft">
                      <KindDot kind={memory.kind} />
                      {memory.kind},{' '}
                      {memory.source === BY_YOU
                        ? 'added by you'
                        : `from ${memory.source}`}
                    </p>
                    <IconButton
                      icon={Pencil}
                      size="small"
                      label={`Edit: ${memory.text}`}
                      onClick={() => setEditing(memory)}
                    />
                    <IconButton
                      icon={Trash2}
                      size="small"
                      label={`Delete: ${memory.text}`}
                      onClick={() => deleteMemory(memory.id)}
                    />
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {shown.length === 0 && (
            <p className="py-10 text-center text-soft">
              {memories.length === 0
                ? 'Nothing saved yet. Add the first memory yourself, or just start chatting.'
                : 'No memory matches. Try another word or category.'}
            </p>
          )}
        </section>

        <section
          aria-labelledby="temporary"
          className="h-fit rounded-2xl border border-dashed border-line-bright p-5"
        >
          <h2 id="temporary" className="text-lg font-semibold">
            Only this chat
          </h2>
          <p className="mt-0.5 text-soft">
            Forgotten when the chat ends. Keep what should last.
          </p>
          <ul className="mt-4 divide-y divide-line">
            {context.map(({ id, text }) => (
              <li key={id} className="flex items-center gap-3 py-3">
                <span className="flex-1">{text}</span>
                <Button icon={ArrowUpRight} onClick={() => keepContext(id)}>
                  Keep
                </Button>
              </li>
            ))}
          </ul>
          {context.length === 0 && <p className="mt-2 text-soft">Nothing right now.</p>}
        </section>
      </div>

      <Dialog
        title={editing?.id ? 'Edit memory' : 'Add memory'}
        isOpen={editing !== undefined}
        onClose={() => setEditing(undefined)}
      >
        <MemoryForm memory={editing ?? {}} onDone={() => setEditing(undefined)} />
      </Dialog>
    </Page>
  );
}

const DOTS: Record<MemoryKind, string> = {
  Personal: 'bg-violet',
  Preference: 'bg-cyan',
  Goal: 'bg-good',
  Project: 'bg-electric',
};

const KindDot = ({ kind }: { kind: MemoryKind }) => (
  <span className={`mr-2 inline-block size-2 rounded-full ${DOTS[kind]}`} />
);

function MemoryForm({ memory, onDone }: { memory: Partial<Memory>; onDone: () => void }) {
  const [text, setText] = useState(memory.text ?? '');
  const [kind, setKind] = useState<MemoryKind>(memory.kind ?? 'Preference');
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        saveMemory({
          id: memory.id,
          kind,
          text: text.trim(),
          source: memory.source ?? BY_YOU,
        });
        onDone();
      }}
    >
      <label className="block">
        <span className="mb-1.5 block font-medium">What should Nexora remember?</span>
        <textarea
          autoFocus
          rows={3}
          maxLength={200}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Prefers examples in Python"
          className="field resize-none"
        />
      </label>
      <Choice label="Category" options={MEMORY_KINDS} value={kind} onChange={setKind} />
      <Button type="submit" kind="primary" className="w-full" disabled={!text.trim()}>
        Save memory
      </Button>
    </form>
  );
}
