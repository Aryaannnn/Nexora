import {
  Activity,
  Bell,
  Brain,
  Files,
  House,
  ListTodo,
  PanelLeft,
  Plus,
  Settings2,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink } from 'react-router';
import { buttonLook, IconButton } from '../components/controls';
import { ICON_URL } from '../components/icon-url';
import { ConversationList } from '../features/chat/ConversationList';
import { BellCount } from '../features/reminders/BellCount';
import { useSession } from '../shared/session-store';

/** The navigation on tablets and larger screens. Phones use MobileNav. */
export function Sidebar(props: {
  onOpenAccount: () => void;
  onOpenReminders: () => void;
}) {
  const { onOpenAccount, onOpenReminders } = props;
  const email = useSession((state) => state.session?.user.email) ?? '';
  const [isOpen, setIsOpen] = useState(() => window.innerWidth >= 1024);

  return (
    <aside
      className={`hidden shrink-0 flex-col overflow-hidden border-r border-line bg-side transition-[width] duration-200 md:flex ${isOpen ? 'w-67' : 'w-19'}`}
    >
      <div className="flex h-18 shrink-0 items-center gap-2 px-4.5">
        {isOpen && (
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-3 rounded-lg">
            <img src={ICON_URL} alt="" className="size-9 shrink-0" />
            <span className="whitespace-nowrap">
              <span className="block text-[1.05rem] leading-tight font-semibold">
                Nexora
              </span>
              <span className="block text-xs text-soft">Your Mind. Amplified.</span>
            </span>
          </Link>
        )}
        <IconButton
          icon={PanelLeft}
          label={isOpen ? 'Close sidebar' : 'Open sidebar'}
          onClick={() => setIsOpen(!isOpen)}
        />
      </div>

      <div className="px-3">
        {/* A new chat starts on the home page, with the cursor in the message box. */}
        <Link
          to="/"
          state={{ write: true }}
          title="New chat"
          className={`${buttonLook('primary')} w-full`}
        >
          <Plus className="size-4.5 shrink-0" aria-hidden="true" />
          <span className={isOpen ? '' : 'sr-only'}>New chat</span>
        </Link>
      </div>

      <nav aria-label="Main" className="mt-3 flex flex-col gap-1 px-3">
        <Place to="/" label="Home" icon={House} isOpen={isOpen} />
        <Place to="/tasks" label="Tasks" icon={ListTodo} isOpen={isOpen} />
        <button
          type="button"
          onClick={onOpenReminders}
          title={isOpen ? undefined : 'Reminders'}
          className="relative flex h-11 items-center gap-3 rounded-xl border border-transparent px-3.5 whitespace-nowrap text-soft transition-colors hover:text-ink"
        >
          <Bell className="size-5 shrink-0" aria-hidden="true" />
          <span className={isOpen ? '' : 'sr-only'}>Reminders</span>
          <BellCount className={isOpen ? 'ml-auto' : 'absolute top-0.5 right-0.5'} />
        </button>
        <Place to="/documents" label="Documents" icon={Files} isOpen={isOpen} />
        <Place to="/memory" label="Memory" icon={Brain} isOpen={isOpen} />
        <Place to="/status" label="Status" icon={Activity} isOpen={isOpen} />
      </nav>

      {isOpen ? (
        <nav aria-label="Chats" className="mt-5 flex min-h-0 flex-1 flex-col">
          <h2 className="px-6 pb-1.5 text-sm text-soft">Your chats</h2>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            <ConversationList />
          </div>
        </nav>
      ) : (
        <div className="flex-1" />
      )}

      <div className="shrink-0 border-t border-line p-3">
        <button
          type="button"
          onClick={onOpenAccount}
          title="Account and theme"
          className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-glass"
        >
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-[#3568e6] to-[#7a5cea] font-semibold text-white"
          >
            {email.charAt(0).toUpperCase()}
          </span>
          <span className={isOpen ? 'min-w-0 flex-1' : 'sr-only'}>
            <span className="block truncate text-sm font-medium">{email}</span>
            <span className="block text-xs text-soft">Account and theme</span>
          </span>
          {isOpen && (
            <Settings2 className="size-4.5 shrink-0 text-soft" aria-hidden="true" />
          )}
        </button>
      </div>
    </aside>
  );
}

function Place(props: { to: string; label: string; icon: LucideIcon; isOpen: boolean }) {
  const { to, label, icon: Icon, isOpen } = props;
  return (
    <NavLink
      to={to}
      title={isOpen ? undefined : label}
      className={({ isActive }) =>
        `flex h-11 items-center gap-3 rounded-xl border px-3.5 whitespace-nowrap transition-colors ${
          isActive
            ? 'glass text-ink [&_svg]:text-cyan'
            : 'border-transparent text-soft hover:text-ink'
        }`
      }
    >
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <span className={isOpen ? '' : 'sr-only'}>{label}</span>
    </NavLink>
  );
}
