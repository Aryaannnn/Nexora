import { refreshSession } from './auth-client';
import { readEvents } from './event-stream';
import { isLoggedOutError, open, send } from './http';
import { useSession } from './session-store';

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return withLogin((token) => send<T>(path, { signal }, token));
}

export function apiSend<T>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  return withLogin((token) => send<T>(path, withBody(method, body), token));
}

/** Sends a file just as it is. Its name goes along, encoded, because headers are ASCII. */
export function apiUpload<T>(path: string, file: File): Promise<T> {
  const headers = {
    'content-type': 'application/octet-stream',
    'x-file-name': encodeURIComponent(file.name.toWellFormed()),
  };
  return withLogin((token) =>
    send<T>(path, { method: 'POST', headers, body: file }, token),
  );
}

/** Sends a recording from memory. It never becomes a file. */
export function apiSendSound<T>(
  path: string,
  sound: ArrayBuffer,
  signal: AbortSignal,
): Promise<T> {
  const headers = { 'content-type': 'audio/wav' };
  return withLogin((token) =>
    send<T>(path, { method: 'POST', headers, body: sound, signal }, token),
  );
}

/** Sends something and gives the answer event by event, while it is being made. */
export async function* apiStream<T>(
  path: string,
  body: unknown,
  signal: AbortSignal,
): AsyncGenerator<T> {
  const init = { ...withBody('POST', body), signal };
  yield* readEvents<T>(await withLogin((token) => open(path, init, token)));
}

const withBody = (method: string, body: unknown): RequestInit => ({
  method,
  ...(body !== undefined && {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }),
});

/**
 * The way every page calls the API. It adds the access token, and when that has
 * expired it gets a new one and tries once more, so no page has to think about it.
 */
async function withLogin<T>(call: (accessToken?: string) => Promise<T>): Promise<T> {
  const used = useSession.getState().session;
  try {
    return await call(used?.accessToken);
  } catch (error) {
    const current = useSession.getState().session;
    if (!isLoggedOutError(error) || !used || !current) throw error;

    // Another request may have renewed the token while this one was on its way.
    const isOld = current.accessToken !== used.accessToken;
    const renewed = isOld ? current : await refreshSession();

    // Another tab may have logged in as someone else. Never repeat a request as them.
    if (renewed.user.id !== used.user.id) throw error;

    return call(renewed.accessToken);
  }
}
