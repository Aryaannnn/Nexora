import type { Session } from '@assistant/contracts';
import { create } from 'zustand';

interface SessionState {
  session: Session | null;
  /** True after the server stopped accepting our token, so the login page can say so. */
  hasExpired: boolean;
  start: (session: Session) => void;
  expire: () => void;
}

/**
 * Who is logged in. Unlike the theme store, this one is not saved anywhere: anything in
 * localStorage can be read by any script on the page, including a malicious one. The
 * price is that refreshing the page logs you out.
 */
export const useSession = create<SessionState>()((set) => ({
  session: null,
  hasExpired: false,
  start: (session) => set({ session, hasExpired: false }),
  expire: () => set({ session: null, hasExpired: true }),
}));
