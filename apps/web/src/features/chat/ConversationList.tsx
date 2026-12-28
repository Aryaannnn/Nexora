import { useEffect } from 'react';
import { Link, NavLink } from 'react-router';
import { useSession } from '../../shared/session-store';
import { useConversations } from './use-chat';

interface ConversationListProps {
  /** Matters on a phone only. On wider screens the sidebar is always there. */
  isOpen: boolean;
  onClose: () => void;
}

/** The sidebar with a person's chats. On a phone it is a menu over the page. */
export function ConversationList({ isOpen, onClose }: ConversationListProps) {
  const email = useSession((state) => state.session?.user.email);
  const { data, error, refetch } = useConversations();

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isOpen, onClose]);

  return (
    <>
      {isOpen && (
        <button
          type="button"
          aria-label="Close the menu"
          onClick={onClose}
          className="fixed inset-0 z-10 bg-black/50 md:hidden"
        />
      )}
      <nav
        aria-label="Chats"
        className={`${isOpen ? 'fixed inset-y-0 left-0 z-20 flex' : 'hidden'} w-72 max-w-[85vw] shrink-0 flex-col border-r border-line bg-canvas p-3 md:static md:z-auto md:flex`}
      >
        <Link
          to="/"
          onClick={onClose}
          className="rounded-lg bg-accent px-4 py-2.5 text-center font-medium text-canvas transition-opacity hover:opacity-90"
        >
          New chat
        </Link>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {error && !data ? (
            <div role="alert" className="px-3 py-2 text-sm">
              <p className="text-bad">Your chats could not be loaded.</p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="mt-1 cursor-pointer font-medium text-accent hover:underline"
              >
                Load again
              </button>
            </div>
          ) : !data ? (
            <p className="px-3 py-2 text-sm text-muted">Loading chats…</p>
          ) : data.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted">No chats yet.</p>
          ) : (
            <ul className="space-y-0.5">
              {data.map(({ id, title }) => (
                <li key={id}>
                  <NavLink
                    to={`/chats/${id}`}
                    onClick={onClose}
                    className={({ isActive }) =>
                      `block truncate rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-line/50 ${isActive ? 'bg-line/70 font-medium' : 'text-muted'}`
                    }
                  >
                    {title}
                  </NavLink>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-3 truncate border-t border-line px-3 pt-3 text-sm text-muted">
          {email}
        </p>
      </nav>
    </>
  );
}
