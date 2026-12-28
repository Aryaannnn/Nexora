import { AudioLines, PanelLeft, Plus, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import icon from '../assets/icon.svg?inline';
import { IconButton } from '../components/controls';
import { go, openChat, useApp } from '../data/store';
import type { View } from '../data/types';
import { HistoryDialog } from '../features/chat/HistoryDialog';
import { PLACES } from './navigation';

/** The navigation on tablets and larger screens. Phones use MobileNav. */
export function Sidebar() {
  const view = useApp((state) => state.view);
  const chats = useApp((state) => state.chats);
  const chatId = useApp((state) => state.chatId);
  const name = useApp((state) => state.preferences.name);
  const [isOpen, setIsOpen] = useState(() => window.innerWidth >= 1024);
  const [isSearching, setIsSearching] = useState(false);

  const home = PLACES[0]!;
  const settings = PLACES.at(-1)!;
  const places = PLACES.slice(1, -1);

  return (
    <motion.aside
      initial={false}
      animate={{ width: isOpen ? 268 : 76 }}
      className="hidden shrink-0 flex-col overflow-hidden border-r border-line bg-[rgb(7_10_20/0.55)] md:flex"
    >
      <div className="flex h-18 shrink-0 items-center gap-3 px-4.5">
        {isOpen && (
          <button
            type="button"
            onClick={() => go('home')}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
          >
            <img src={icon} alt="" className="size-9 shrink-0" />
            <span className="min-w-0 whitespace-nowrap">
              <span className="block text-[1.05rem] leading-tight font-semibold">
                Nexora
              </span>
              <span className="block text-xs text-soft">Your Mind. Amplified.</span>
            </span>
          </button>
        )}
        <IconButton
          icon={PanelLeft}
          label={isOpen ? 'Close sidebar' : 'Open sidebar'}
          onClick={() => setIsOpen(!isOpen)}
        />
      </div>

      <nav
        aria-label="Main"
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto px-3 pb-3"
      >
        <div className={`mb-3 flex gap-2 ${isOpen ? '' : 'flex-col'}`}>
          <button
            type="button"
            onClick={() => openChat(null)}
            title="New chat"
            className="flex h-11 min-w-0 shrink-0 grow items-center justify-center gap-2 rounded-xl bg-linear-to-r from-[#3f78f2] to-[#5a63f0] font-medium whitespace-nowrap text-white shadow-[0_8px_28px_-10px_#3f78f2] transition-[filter,box-shadow] hover:shadow-[0_10px_34px_-8px_#4c86ff] hover:brightness-110"
          >
            <Plus className="size-4.5 shrink-0" />
            {isOpen ? 'New chat' : <span className="sr-only">New chat</span>}
          </button>
          <button
            type="button"
            onClick={() => go('voice')}
            title="Voice mode"
            aria-label="Voice mode"
            className="glass flex h-11 shrink-0 items-center justify-center rounded-xl px-3.5 text-cyan transition-colors hover:border-line-bright"
          >
            <AudioLines className="size-5" />
          </button>
        </div>

        <Place {...home} isOpen={isOpen} isActive={view === 'home'} />
        {places.map((place) => (
          <Place
            key={place.view}
            {...place}
            isOpen={isOpen}
            isActive={view === place.view}
          />
        ))}

        {isOpen && (
          <section className="mt-5" aria-label="Recent chats">
            <div className="flex items-center justify-between pr-1 pl-3">
              <h2 className="text-sm text-soft">Recent chats</h2>
              <IconButton
                icon={Search}
                label="Search chats"
                size="small"
                onClick={() => setIsSearching(true)}
              />
            </div>
            <ul className="mt-1 space-y-0.5">
              {chats.slice(0, 6).map((chat) => {
                const isActive = view === 'chat' && chat.id === chatId;
                return (
                  <li key={chat.id}>
                    <button
                      type="button"
                      onClick={() => openChat(chat.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full truncate rounded-lg px-3 py-2 text-left text-[0.94rem] transition-colors ${
                        isActive
                          ? 'bg-glass text-ink'
                          : 'text-soft hover:bg-glass hover:text-ink'
                      }`}
                    >
                      {chat.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </nav>

      <div className="shrink-0 border-t border-line p-3">
        <button
          type="button"
          onClick={() => go(settings.view)}
          title="Settings"
          className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-glass ${
            view === 'preferences' ? 'bg-glass' : ''
          }`}
        >
          <Avatar name={name} />
          {isOpen && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{name}</span>
                <span className="block text-xs text-soft">Preview with sample data</span>
              </span>
              <settings.icon className="size-4.5 shrink-0 text-soft" />
            </>
          )}
        </button>
      </div>
      <HistoryDialog isOpen={isSearching} onClose={() => setIsSearching(false)} />
    </motion.aside>
  );
}

function Place(props: {
  view: View;
  label: string;
  icon: (typeof PLACES)[number]['icon'];
  isOpen: boolean;
  isActive: boolean;
}) {
  const { view, label, icon: Icon, isOpen, isActive } = props;
  return (
    <button
      type="button"
      onClick={() => go(view)}
      title={isOpen ? undefined : label}
      aria-label={label}
      aria-current={isActive ? 'page' : undefined}
      className={`relative flex h-11 shrink-0 items-center gap-3 rounded-xl px-3.5 whitespace-nowrap transition-colors ${
        isActive ? 'text-ink' : 'text-soft hover:text-ink'
      }`}
    >
      {isActive && (
        <motion.span
          layoutId="active-place"
          className="glass absolute inset-0 rounded-xl"
        />
      )}
      <Icon className={`relative size-5 shrink-0 ${isActive ? 'text-cyan' : ''}`} />
      {isOpen && <span className="relative">{label}</span>}
    </button>
  );
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-[#3f78f2] to-[#8a6cf5] font-semibold text-white">
      {name.trim().charAt(0).toUpperCase() || 'N'}
    </span>
  );
}
