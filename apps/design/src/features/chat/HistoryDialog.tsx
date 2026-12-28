import { useState } from 'react';
import { SearchField } from '../../components/controls';
import { Dialog } from '../../components/Dialog';
import { openChat, useApp } from '../../data/store';

/** Every chat, with a search that also looks inside the messages. */
export function HistoryDialog(props: { isOpen: boolean; onClose: () => void }) {
  const chats = useApp((state) => state.chats);
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  const found = chats.filter(({ title, messages }) =>
    [title, ...messages.map(({ content }) => content)].some((text) =>
      text.toLowerCase().includes(wanted),
    ),
  );

  return (
    <Dialog title="All chats" isOpen={props.isOpen} onClose={props.onClose}>
      <SearchField
        label="Search chats and messages"
        value={search}
        onChange={setSearch}
      />
      <ul className="mt-4 space-y-1">
        {found.map((chat) => (
          <li key={chat.id}>
            <button
              type="button"
              onClick={() => {
                props.onClose();
                openChat(chat.id);
              }}
              className="flex min-h-12 w-full items-center justify-between gap-4 rounded-xl px-3 text-left transition-colors hover:bg-white/6"
            >
              <span className="truncate">{chat.title}</span>
              <span className="shrink-0 text-sm text-soft">{chat.when}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.length === 0 && (
        <p className="py-6 text-center text-soft">No chat contains “{search}”.</p>
      )}
    </Dialog>
  );
}
