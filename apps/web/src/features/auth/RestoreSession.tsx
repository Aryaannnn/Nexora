import { Outlet } from 'react-router';
import { Button } from '../../components/controls';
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
        <p role="status" className="text-center text-soft">
          Opening Nexora…
        </p>
      ) : (
        <div role="alert">
          <h1 className="text-3xl font-semibold tracking-tight">
            The server cannot be reached
          </h1>
          <p className="mt-3 text-soft">You have not been logged out.</p>
          <Button kind="primary" onClick={() => void restoreSession()} className="mt-5">
            Try again
          </Button>
        </div>
      )}
    </section>
  );
}
