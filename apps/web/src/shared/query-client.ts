import { QueryClient } from '@tanstack/react-query';
import { useSession } from './session-store';

/** Remembers the server's answers, so that pages open quickly. */
export const queryClient = new QueryClient({
  // Everything runs on this computer, so it must also work without internet. The
  // default would wait silently until the browser is online.
  defaultOptions: {
    queries: { networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});

/**
 * Forgets every cached answer when the person logs out, is logged out, or is replaced
 * by someone else. Nobody may see what the person before them was looking at.
 */
export function startCacheCleanup(): () => void {
  return useSession.subscribe(({ session }, before) => {
    if (before.session && before.session.user.id !== session?.user.id) {
      queryClient.clear();
    }
  });
}
