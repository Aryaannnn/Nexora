import { NavLink } from 'react-router';
import { LINK } from '../../components/controls';
import { useConversations } from './use-chat';

/** A person's chats. In the sidebar, and in a dialog on a phone. */
export function ConversationList({ onOpen }: { onOpen?: () => void }) {
  const { data, error, refetch } = useConversations();

  if (error && !data) {
    return (
      <div role="alert" className="px-3 py-2 text-sm">
        <p className="text-bad">Your chats could not be loaded.</p>
        <button type="button" onClick={() => void refetch()} className={`mt-1 ${LINK}`}>
          Load again
        </button>
      </div>
    );
  }
  if (!data) return <p className="px-3 py-2 text-sm text-soft">Loading chats…</p>;
  if (data.length === 0)
    return <p className="px-3 py-2 text-sm text-soft">No chats yet.</p>;

  return (
    <ul className="space-y-0.5">
      {data.map(({ id, title }) => (
        <li key={id}>
          <NavLink
            to={`/chats/${id}`}
            onClick={onOpen}
            className={({ isActive }) =>
              `block truncate rounded-lg px-3 py-2.5 text-[0.94rem] transition-colors hover:bg-glass hover:text-ink ${isActive ? 'bg-glass text-ink' : 'text-soft'}`
            }
          >
            {title}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}
