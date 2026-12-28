import { AudioLines, Ellipsis, History } from 'lucide-react';
import { useState } from 'react';
import { Dialog } from '../components/Dialog';
import { go, useApp } from '../data/store';
import { HistoryDialog } from '../features/chat/HistoryDialog';
import { CHAT, PLACES, type NavigationItem } from './navigation';

const find = (view: string) => PLACES.find((place) => place.view === view)!;
const REST = ['documents', 'memory', 'tools', 'analytics', 'preferences'].map(find);

/** The bar at the bottom of a phone, with voice in the middle, under the thumb. */
export function MobileNav() {
  const view = useApp((state) => state.view);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  return (
    <>
      <nav
        aria-label="Main"
        className="grid h-17 shrink-0 grid-cols-5 items-center border-t border-line bg-[rgb(7_10_20/0.9)] px-1 md:hidden"
      >
        <Tab {...find('home')} isActive={view === 'home'} />
        <Tab {...CHAT} isActive={view === 'chat'} />
        <button
          type="button"
          onClick={() => go('voice')}
          aria-label="Voice mode"
          className="mx-auto -mt-6 flex size-15 items-center justify-center rounded-full border border-[#9cc8ff]/50 bg-[radial-gradient(circle_at_35%_25%,#7fdcff,#3d74f0_45%,#4a37b8)] text-white shadow-[0_6px_30px_-4px_#3f78f2]"
        >
          <AudioLines className="size-6" />
        </button>
        <Tab {...find('tasks')} isActive={view === 'tasks'} />
        <button
          type="button"
          onClick={() => setIsMoreOpen(true)}
          className={`flex h-full flex-col items-center justify-center gap-1 text-xs ${
            REST.some((place) => place.view === view) ? 'text-ink' : 'text-soft'
          }`}
        >
          <Ellipsis className="size-5.5" />
          More
        </button>
      </nav>

      <Dialog title="More" isOpen={isMoreOpen} onClose={() => setIsMoreOpen(false)}>
        <div className="grid grid-cols-2 gap-2.5">
          {REST.map(({ view: target, label, icon: Icon }) => (
            <button
              key={target}
              type="button"
              onClick={() => {
                setIsMoreOpen(false);
                go(target);
              }}
              className="glass flex flex-col items-start gap-3 rounded-2xl p-4 text-left"
            >
              <Icon className="size-5.5 text-cyan" />
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setIsMoreOpen(false);
              setIsHistoryOpen(true);
            }}
            className="glass flex flex-col items-start gap-3 rounded-2xl p-4 text-left"
          >
            <History className="size-5.5 text-cyan" />
            All chats
          </button>
        </div>
      </Dialog>
      <HistoryDialog isOpen={isHistoryOpen} onClose={() => setIsHistoryOpen(false)} />
    </>
  );
}

function Tab({
  view,
  label,
  icon: Icon,
  isActive,
}: NavigationItem & { isActive: boolean }) {
  return (
    <button
      type="button"
      onClick={() => go(view)}
      aria-current={isActive ? 'page' : undefined}
      className={`flex h-full flex-col items-center justify-center gap-1 text-xs ${
        isActive ? 'text-ink' : 'text-soft'
      }`}
    >
      <Icon className={`size-5.5 ${isActive ? 'text-cyan' : ''}`} />
      {label}
    </button>
  );
}
