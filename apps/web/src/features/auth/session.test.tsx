import type { Session } from '@assistant/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/router';
import { apiGet } from '../../shared/api-client';
import { restoreSession } from '../../shared/auth-client';
import { queryClient, startCacheCleanup } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';

const user = {
  id: '1',
  email: 'ada@example.com',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const chat = { id: 'c1', title: 'Private plans', updatedAt: user.createdAt };
const refuse = () =>
  Response.json({ code: 'NO', message: 'No.', requestId: 'r1' }, { status: 401 });

/**
 * A small stand-in for our API and the browser's cookie. Like the real one, each
 * refresh cookie works once, and using an old one ends the session.
 */
function createServer() {
  const state = {
    cookie: 1, // What the browser holds. All tabs share it.
    accepted: 1 as number | null, // What the server accepts. null: the session is over.
    refreshes: 0,
    owner: user,
    isOffline: false,
  };
  const sessionNow = (): Session => ({
    accessToken: `token-${state.accepted}`,
    expiresInSeconds: 900,
    user: state.owner,
  });

  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const sentCookie = state.cookie; // Fixed at the moment of sending.
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (state.isOffline) throw new TypeError('Failed to fetch');

    if (input.endsWith('/auth/refresh')) {
      state.refreshes++;
      if (state.accepted === null || sentCookie !== state.accepted) {
        state.accepted = null;
        return refuse();
      }
      state.accepted++;
      state.cookie = state.accepted;
      return Response.json(sessionNow());
    }
    if (input.endsWith('/auth/logout')) {
      state.accepted = null;
      return new Response(null, { status: 204 });
    }
    const token = new Headers(init?.headers).get('authorization');
    // Like the real API: any token of ours works until it expires or the session ends.
    const isValid = state.accepted !== null && /^Bearer token-\d+$/.test(token ?? '');
    if (!isValid) return refuse();
    if (input.endsWith('/documents')) return Response.json([]);
    if (input.endsWith('/reminders')) return Response.json({ due: [], nextAt: null });
    return Response.json(input.endsWith('/conversations') ? [chat] : state.owner);
  });
  return { state, fetch, sessionNow };
}

/** The browser's lock, which jsdom does not have: one at a time, in order. */
function createLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, work: () => Promise<unknown>) => {
      const result = last.then(work);
      last = result.catch(() => undefined);
      return result;
    },
  };
}

let server: ReturnType<typeof createServer>;
let stopCleanup: () => void;

function openPage(address = '/') {
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider
        router={createMemoryRouter(routes, { initialEntries: [address] })}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  useSession.setState(useSession.getInitialState());
  queryClient.clear();
  stopCleanup = startCacheCleanup();
});
afterEach(() => {
  stopCleanup();
  vi.unstubAllGlobals();
});

describe('opening the page', () => {
  it('restores an earlier login without showing the login page', async () => {
    openPage();
    expect(screen.getByRole('status')).toHaveTextContent('Opening Nexora');
    await restoreSession();
    expect(await screen.findByText(user.email)).toBeInTheDocument();
  });

  it('shows the login page, and no complaint, to a new visitor', async () => {
    server.state.accepted = null;
    openPage();
    await restoreSession();
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByText(/session has ended/)).not.toBeInTheDocument();
  });

  it('offers to try again when the server cannot be reached', async () => {
    server.state.isOffline = true;
    openPage();
    await restoreSession();
    expect(await screen.findByText('The server cannot be reached')).toBeInTheDocument();

    server.state.isOffline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(user.email)).toBeInTheDocument();
  });
});

describe('an expired access token', () => {
  const expired = (): Session => ({ ...server.sessionNow(), accessToken: 'too-old' });

  it('is renewed once for several requests, which then succeed', async () => {
    useSession.getState().start(expired());
    const answers = await Promise.all([apiGet('/me'), apiGet('/me'), apiGet('/me')]);
    expect(answers).toEqual([user, user, user]);
    expect(server.state.refreshes).toBe(1);
  });

  it('is not renewed again and again when the server keeps refusing', async () => {
    useSession.getState().start(expired());
    server.state.accepted = null;
    await expect(apiGet('/me')).rejects.toThrow('No.');
    expect(server.fetch).toHaveBeenCalledTimes(2); // /me, then one refresh.
    expect(useSession.getState()).toMatchObject({ session: null, hasExpired: true });
  });

  it('keeps the login when only the connection failed', async () => {
    useSession.getState().start(expired());
    server.fetch.mockImplementationOnce(async () => {
      server.state.isOffline = true;
      return refuse();
    });
    await expect(apiGet('/me')).rejects.toThrow('Failed to fetch');
    expect(useSession.getState().session).not.toBeNull();
  });

  it('never repeats a request as someone else', async () => {
    useSession.getState().start(expired());
    server.state.owner = { ...user, id: '2', email: 'grace@example.com' };
    await expect(apiGet('/me')).rejects.toThrow('No.');
    expect(server.fetch).toHaveBeenCalledTimes(2); // No second /me.
  });

  it('is renewed safely by two tabs at the same moment', async () => {
    vi.stubGlobal('navigator', { locks: createLocks() }); // Shared by all tabs.

    // Loading the files twice gives two separate copies, just like two tabs.
    const openTab = async () => {
      vi.resetModules();
      const client = await import('../../shared/api-client');
      const store = await import('../../shared/session-store');
      store.useSession.getState().start(expired());
      return client;
    };
    const [first, second] = [await openTab(), await openTab()];
    expect(first.apiGet).not.toBe(second.apiGet);

    const answers = await Promise.allSettled([first.apiGet('/me'), second.apiGet('/me')]);

    // Both tabs renewed, one after the other. Nobody was mistaken for a thief.
    expect(server.state.refreshes).toBe(2);
    expect(server.state.accepted).toBe(3);
    expect(answers.every((answer) => answer.status === 'fulfilled')).toBe(true);
  });
});

describe('logging out', () => {
  it('shows the login page and forgets all cached data', async () => {
    useSession.getState().start(server.sessionNow());
    openPage();
    const chats = within(screen.getByRole('navigation', { name: 'Chats' }));
    expect(await chats.findByText(chat.title)).toBeInTheDocument();
    expect(queryClient.getQueryCache().getAll()).not.toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByText(/session has ended/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument();
    expect(screen.queryAllByText(chat.title)).toEqual([]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(server.state.accepted).toBeNull();
  });

  it('says so when it failed, and stays logged in', async () => {
    useSession.getState().start(server.sessionNow());
    openPage();
    await screen.findByText(user.email);
    server.state.isOffline = true;

    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText(/Not logged out/)).toBeInTheDocument();
    await waitFor(() => expect(useSession.getState().session).not.toBeNull());
  });
});
