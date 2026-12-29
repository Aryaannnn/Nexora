import { isLocalAddress } from './local-address.js';

/** A request that the door did not let out. */
export class RefusedRequestError extends Error {
  override name = 'RefusedRequestError';
}

export type Send = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * The one door for web requests of Node.js. Nothing else here may call `fetch`, and a
 * test makes sure of it.
 *
 * It leads to our own AI service and nowhere else. The list of internet addresses is
 * empty, so there is nothing to write on a receipt: whatever leaves the computer goes
 * through the door of the AI service, which writes it down.
 */
export function openDoor(aiServiceUrl: string): Send {
  if (!isLocalAddress(aiServiceUrl)) {
    throw new RefusedRequestError('The AI service must run on this computer.');
  }
  const { origin } = new URL(aiServiceUrl);

  return async (path, init) => {
    const address = new URL(path, aiServiceUrl);
    // Not the address itself: it could contain private text.
    if (address.origin !== origin || !address.pathname.startsWith('/internal/')) {
      throw new RefusedRequestError('This address is not allowed.');
    }
    const response = await fetch(address, { ...init, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel(); // Free the connection.
      throw new RefusedRequestError('The answer pointed to another address.');
    }
    return response;
  };
}
