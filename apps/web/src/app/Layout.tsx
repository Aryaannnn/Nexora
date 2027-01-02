import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { ICON_URL } from '../components/icon-url';
import { ReminderPopups } from '../features/reminders/ReminderPopups';
import { RemindersDialog } from '../features/reminders/RemindersDialog';
import { useSession } from '../shared/session-store';
import { AccountDialog } from './AccountDialog';
import { MobileNav } from './MobileNav';
import { Sidebar } from './Sidebar';
import { ThemeChoice } from './ThemeChoice';

/**
 * The frame around every page. <Outlet /> is where the current page appears.
 * The public demo has no accounts, so nobody can log out there, and no voice in a chat.
 */
export function Layout(props: {
  canLogOut?: boolean;
  canSpeak?: boolean;
  canNotify?: boolean;
}) {
  const { canLogOut = true, canSpeak = true, canNotify = true } = props;
  const isLoggedIn = useSession((state) => state.session !== null);
  // Until we know, show neither frame. Otherwise the wrong one flashes by.
  const isVisitor = useSession(
    (state) => !state.session && state.restoring !== 'pending',
  );
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isBellOpen, setIsBellOpen] = useState(false);
  const openReminders = () => setIsBellOpen(true);
  const openAccount = () => setIsAccountOpen(true);

  return (
    <div className="ambient flex h-dvh overflow-hidden">
      {isLoggedIn && (
        <Sidebar onOpenAccount={openAccount} onOpenReminders={openReminders} />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {isVisitor && <VisitorBar />}
        {/* This part scrolls, not the page, so the message box can stay in view. */}
        <main className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
        {isLoggedIn && (
          <MobileNav onOpenAccount={openAccount} onOpenReminders={openReminders} />
        )}
      </div>
      {isLoggedIn && <ReminderPopups canNotify={canNotify} />}
      {isLoggedIn && isBellOpen && (
        <RemindersDialog canNotify={canNotify} onClose={() => setIsBellOpen(false)} />
      )}
      {isLoggedIn && isAccountOpen && (
        <AccountDialog
          canLogOut={canLogOut}
          canSpeak={canSpeak}
          onClose={() => setIsAccountOpen(false)}
        />
      )}
    </div>
  );
}

/** What someone sees at the top before logging in. */
function VisitorBar() {
  return (
    <header className="flex h-17 shrink-0 items-center gap-2 px-4 sm:px-6">
      <Link to="/" className="mr-auto flex items-center gap-2.5 rounded-lg font-semibold">
        <img src={ICON_URL} alt="" className="size-8" />
        Nexora
      </Link>
      <Link
        to="/status"
        className="rounded-lg px-3 py-2 text-sm text-soft transition-colors hover:text-ink"
      >
        Status
      </Link>
      <ThemeChoice />
    </header>
  );
}
