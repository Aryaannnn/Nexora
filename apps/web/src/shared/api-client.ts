import { refreshSession } from './auth-client';
import { isLoggedOutError, send } from './http';
import { useSession } from './session-store';

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { signal });
}

export function apiSend<T>(
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  return request<T>(path, {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
}

/**
 * The way every page calls the API. It adds the access token, and when that has
 * expired it gets a new one and tries once more, so no page has to think about it.
 */
async function request<T>(path: string, init: RequestInit): Promise<T> {
  const used = useSession.getState().session;
  try {
    return await send<T>(path, init, used?.accessToken);
  } catch (error) {
    const current = useSession.getState().session;
    if (!isLoggedOutError(error) || !used || !current) throw error;

    // Another request may have renewed the token while this one was on its way.
    const isOld = current.accessToken !== used.accessToken;
    const renewed = isOld ? current : await refreshSession();

    // Another tab may have logged in as someone else. Never repeat a request as them.
    if (renewed.user.id !== used.user.id) throw error;

    return send<T>(path, init, renewed.accessToken);
  }
}
