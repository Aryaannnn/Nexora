import { Link, Outlet } from 'react-router';
import { LogoutButton } from '../features/auth/LogoutButton';
import { useTheme } from '../shared/theme-store';

/** The frame around every page. <Outlet /> is where the current page appears. */
export function Layout() {
  const { theme, toggle } = useTheme();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between border-b border-line px-5 py-3">
        <Link to="/" className="flex items-center gap-2.5 font-semibold">
          <img src="/icon.svg" alt="" className="size-7" />
          Nexora
        </Link>
        <nav className="flex items-center gap-1">
          <Link
            to="/status"
            className="rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:bg-line/50 hover:text-ink"
          >
            Status
          </Link>
          <button
            type="button"
            onClick={toggle}
            className="cursor-pointer rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:bg-line/50 hover:text-ink"
          >
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <LogoutButton />
        </nav>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
