import type { Session } from '@assistant/contracts';
import { create } from 'zustand';

interface SessionState {
  session: Session | null;
  /** True after the server ended our login, so the login page can say so. */
  hasExpired: boolean;
  /** Whether we know yet if an earlier login still counts. See restoreSession. */
  restoring: 'pending' | 'done' | 'failed';
  start: (session: Session) => void;
  /** The person logged out. */
  end: () => void;
  /** The server no longer accepts our login. */
  expire: () => void;
}

/**
 * Who is logged in. Unlike the theme store, this one is not saved anywhere: anything in
 * localStorage can be read by any script on the page, including a malicious one. When
 * the page opens again, the refresh cookie brings the login back instead.
 */
export const useSession = create<SessionState>()((set) => ({
  session: null,
  hasExpired: false,
  restoring: 'pending',
  start: (session) => set({ session, hasExpired: false, restoring: 'done' }),
  end: () => set({ session: null, hasExpired: false }),
  expire: () => set((state) => ({ session: null, hasExpired: state.session !== null })),
}));
