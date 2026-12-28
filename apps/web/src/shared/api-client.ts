import type { ApiError } from '@assistant/contracts';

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

/**
 * The single place where the app calls the API. Login tokens will be added here in
 * milestone 2, so no component has to think about them.
 */
export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { signal });

  if (!response.ok) {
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
