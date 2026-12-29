import { useSession } from '../../../web/src/shared/session-store';
import { createFakeApi } from './fake-api';

/** Puts the fake API in the place of `fetch`, and a made-up person in front of it. */
export function enterDemo(pace = 1): void {
  globalThis.fetch = createFakeApi(pace);
  useSession.getState().start({
    accessToken: 'demo',
    expiresInSeconds: 0,
    user: { id: 'demo', email: 'sample@example.com', createdAt: '2026-01-01T00:00:00Z' },
  });
}
