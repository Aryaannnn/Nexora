import { Outlet } from 'react-router';
import { restoreSession } from '../../shared/auth-client';
import { useSession } from '../../shared/session-store';

/**
 * Waits until we know whether an earlier login still counts. Without it, someone who is
 * logged in would see the login page flash by each time they open the app.
 */
export function RestoreSession() {
  const restoring = useSession((state) => state.restoring);
  if (restoring === 'done') return <Outlet />;

  return (
    <section className="mx-auto max-w-2xl px-5 py-20">
      {restoring === 'pending' ? (
        <p role="status" className="text-muted">
          Opening Nexora…
        </p>
      ) : (
        <div role="alert">
          <h1 className="text-3xl font-semibold tracking-tight">
            The server cannot be reached
          </h1>
          <p className="mt-3 text-muted">You have not been logged out.</p>
          <button
            type="button"
            onClick={() => void restoreSession()}
            className="mt-5 cursor-pointer rounded-lg bg-accent px-4 py-2.5 font-medium text-canvas transition-opacity hover:opacity-90"
          >
            Try again
          </button>
        </div>
      )}
    </section>
  );
}
