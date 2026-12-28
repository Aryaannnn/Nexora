import type { Credentials, Session } from '@assistant/contracts';
import { isLoggedOutError, send } from './http';
import { useSession } from './session-store';

const LOCK = 'nexora-auth';
const TIMEOUT_MS = 15_000;

/**
 * Runs one login, refresh or logout at a time, across all tabs of this browser.
 *
 * The tabs share one refresh cookie, and it works only once. If two tabs sent it
 * together, the second would look like a thief and the server would end the session.
 * With the lock, the second tab waits and then sends the new cookie.
 */
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  // Browsers offer locks only over HTTPS and on localhost.
  if (!('locks' in navigator)) return work();
  return navigator.locks.request(LOCK, work) as Promise<T>;
}

/** Without a time limit, one frozen request would hold the lock for every tab. */
const post = <T>(path: string, body?: unknown): Promise<T> =>
  send<T>(path, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });

export function logIn(
  path: '/auth/login' | '/auth/register',
  credentials: Credentials,
): Promise<void> {
  return oneAtATime(async () => {
    useSession.getState().start(await post<Session>(path, credentials));
  });
}

/** If the server cannot be reached this fails, and the person stays logged in. */
export function logOut(): Promise<void> {
  return oneAtATime(async () => {
    await post('/auth/logout');
    useSession.getState().end();
  });
}

let refreshing: Promise<Session> | undefined;

/** Gets a new access token. Callers in this tab share one request. */
export function refreshSession(): Promise<Session> {
  refreshing ??= oneAtATime(async () => {
    try {
      const session = await post<Session>('/auth/refresh');
      useSession.getState().start(session);
      return session;
    } catch (error) {
      // Only a clear "no" ends the login. A lost connection does not.
      if (isLoggedOutError(error)) useSession.getState().expire();
      throw error;
    }
  }).finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

/** Picks up an earlier login when the page opens, using the cookie. */
export async function restoreSession(): Promise<void> {
  useSession.setState({ restoring: 'pending' });
  try {
    await refreshSession();
  } catch (error) {
    // "Not logged in" is a normal answer. Anything else means we do not know.
    useSession.setState({ restoring: isLoggedOutError(error) ? 'done' : 'failed' });
  }
}
