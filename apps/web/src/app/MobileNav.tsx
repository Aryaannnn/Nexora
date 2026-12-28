import { Activity, CircleUser, House, ListTodo, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useMatch } from 'react-router';
import { Dialog } from '../components/Dialog';
import { ConversationList } from '../features/chat/ConversationList';

const tab = (isActive: boolean) =>
  `flex h-full flex-col items-center justify-center gap-1 text-xs ${
    isActive ? 'text-ink [&_svg]:text-cyan' : 'text-soft'
  }`;

/** The bar at the bottom of a phone. Larger screens use the Sidebar. */
export function MobileNav({ onOpenAccount }: { onOpenAccount: () => void }) {
  const isInChat = useMatch('/chats/:chatId') !== null;
  const [isListOpen, setIsListOpen] = useState(false);

  return (
    <>
      <nav
        aria-label="Phone menu"
        className="grid h-17 shrink-0 grid-cols-5 items-center border-t border-line bg-side px-1 md:hidden"
      >
        <NavLink to="/" className={({ isActive }) => tab(isActive)}>
          <House className="size-5.5" aria-hidden="true" />
          Home
        </NavLink>
        <button
          type="button"
          onClick={() => setIsListOpen(true)}
          className={tab(isInChat)}
        >
          <MessageSquare className="size-5.5" aria-hidden="true" />
          Chats
        </button>
        <NavLink to="/tasks" className={({ isActive }) => tab(isActive)}>
          <ListTodo className="size-5.5" aria-hidden="true" />
          Tasks
        </NavLink>
        <NavLink to="/status" className={({ isActive }) => tab(isActive)}>
          <Activity className="size-5.5" aria-hidden="true" />
          Status
        </NavLink>
        <button type="button" onClick={onOpenAccount} className={tab(false)}>
          <CircleUser className="size-5.5" aria-hidden="true" />
          Account
        </button>
      </nav>

      {isListOpen && (
        <Dialog title="Your chats" onClose={() => setIsListOpen(false)}>
          <ConversationList onOpen={() => setIsListOpen(false)} />
        </Dialog>
      )}
    </>
  );
}
