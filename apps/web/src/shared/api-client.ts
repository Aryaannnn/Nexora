import type { ApiError } from '@assistant/contracts';
import { useSession } from './session-store';

/** A failed API call, with the fields from the shared error shape. */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { signal });
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * The single place where the app calls the API. It adds the login token, so no
 * component has to think about it.
 */
async function request<T>(path: string, init: RequestInit): Promise<T> {
  const token = useSession.getState().session?.accessToken;
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);

  const response = await fetch(`/api/v1${path}`, { ...init, headers });

  if (!response.ok) {
    // We sent a token and it was refused. Forget it, unless a newer login replaced it.
    const current = useSession.getState();
    if (response.status === 401 && token && current.session?.accessToken === token) {
      current.expire();
    }

    // A proxy may answer with HTML instead of our JSON, so parsing may fail.
    const body = (await response.json().catch(() => null)) as Partial<ApiError> | null;
    throw new ApiRequestError(
      body?.message ?? 'The server did not respond as expected.',
      body?.code ?? 'UNKNOWN',
      body?.requestId,
    );
  }

  // TypeScript trusts this type without checking it. The API's contract tests are
  // what make that safe.
  return (await response.json()) as T;
}
