import { Link, Outlet } from 'react-router';
import { LogoutButton } from '../features/auth/LogoutButton';
import { useTheme } from '../shared/theme-store';

/** The frame around every page. <Outlet /> is where the current page appears. */
export function Layout() {
  const { theme, toggle } = useTheme();

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between border-b border-line px-3 py-3 sm:px-5">
        <Link to="/" className="flex items-center gap-2.5 font-semibold">
          <img src="/icon.svg" alt="" className="size-7" />
          Nexora
        </Link>
        <nav className="flex items-center sm:gap-1">
          <Link
            to="/status"
            className="rounded-lg px-2 py-2 text-sm whitespace-nowrap text-muted sm:px-3 transition-colors hover:bg-line/50 hover:text-ink"
          >
            Status
          </Link>
          <button
            type="button"
            onClick={toggle}
            className="cursor-pointer rounded-lg px-2 py-2 text-sm whitespace-nowrap text-muted sm:px-3 transition-colors hover:bg-line/50 hover:text-ink"
          >
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <LogoutButton />
        </nav>
      </header>
      {/* This part scrolls, not the page, so the message box can stay in view. */}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
