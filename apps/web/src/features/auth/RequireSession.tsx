import { Navigate, Outlet } from 'react-router';
import { useSession } from '../../shared/session-store';

/**
 * Shows the pages inside it only to someone who is logged in.
 *
 * This is for convenience, not security: anyone can change code in their own browser.
 * The real protection is that the API refuses requests without a valid token.
 */
export function RequireSession() {
  const session = useSession((state) => state.session);
  return session ? <Outlet /> : <Navigate to="/login" replace />;
}
