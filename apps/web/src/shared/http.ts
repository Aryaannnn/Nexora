import type { ApiError } from '@assistant/contracts';

/** A failed API call, with the fields from the shared error shape. */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export const isLoggedOutError = (error: unknown): boolean =>
  error instanceof ApiRequestError && error.status === 401;

/** Our API writes messages for people. Anything else means we never reached it. */
export function messageFor(error: Error): string {
  if (error instanceof ApiRequestError) return error.message;
  return 'The server cannot be reached. Please try again.';
}

/** Sends one request to the API and returns the data in its answer. */
export async function send<T>(
  path: string,
  init?: RequestInit,
  accessToken?: string,
): Promise<T> {
  const response = await open(path, init, accessToken);
  if (response.status === 204) return undefined as T; // "Done, nothing to add."

  // TypeScript trusts this type without checking it. The API's contract tests are
  // what make that safe.
  return (await response.json()) as T;
}

/**
 * Sends one request to the API and turns a failure into an ApiRequestError. It knows
 * nothing about logins: that is the job of api-client.ts and auth-client.ts.
 */
export async function open(
  path: string,
  init: RequestInit = {},
  accessToken?: string,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);

  const response = await fetch(`/api/v1${path}`, { ...init, headers });

  if (!response.ok) {
    // A proxy may answer with HTML instead of our JSON, so parsing may fail.
    const body = (await response.json().catch(() => null)) as Partial<ApiError> | null;
    throw new ApiRequestError(
      body?.message ?? 'The server did not respond as expected.',
      response.status,
      body?.code ?? 'UNKNOWN',
      body?.requestId,
    );
  }

  return response;
}
