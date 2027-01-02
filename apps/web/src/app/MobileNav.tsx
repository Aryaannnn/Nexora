import { Bell, CircleUser, Files, House, ListTodo, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useMatch } from 'react-router';
import { Dialog } from '../components/Dialog';
import { BellCount } from '../features/reminders/BellCount';
import { ConversationList } from '../features/chat/ConversationList';

const tab = (isActive: boolean) =>
  `flex h-full flex-col items-center justify-center gap-1 text-[0.68rem] ${
    isActive ? 'text-ink [&_svg]:text-cyan' : 'text-soft'
  }`;

/** The bar at the bottom of a phone. Larger screens use the Sidebar. */
export function MobileNav(props: {
  onOpenAccount: () => void;
  onOpenReminders: () => void;
}) {
  const { onOpenAccount, onOpenReminders } = props;
  const isInChat = useMatch('/chats/:chatId') !== null;
  const [isListOpen, setIsListOpen] = useState(false);

  return (
    <>
      <nav
        aria-label="Phone menu"
        className="grid h-17 shrink-0 grid-cols-6 items-center border-t border-line bg-side px-1 md:hidden"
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
        <button
          type="button"
          onClick={onOpenReminders}
          className={`relative ${tab(false)}`}
        >
          <Bell className="size-5.5" aria-hidden="true" />
          Reminders
          <BellCount className="absolute top-1 right-1.5" />
        </button>
        <NavLink to="/documents" className={({ isActive }) => tab(isActive)}>
          <Files className="size-5.5" aria-hidden="true" />
          Documents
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
