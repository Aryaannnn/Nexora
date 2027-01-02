import type { Session } from '@assistant/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/router';
import { useSession } from '../../shared/session-store';

const PASSWORD = 'correct horse battery';
const session: Session = {
  accessToken: 'the-token',
  expiresInSeconds: 900,
  user: { id: '1', email: 'ada@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
};
const fetchMock = vi.fn<typeof fetch>();

function openPage(address: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider
        router={createMemoryRouter(routes, { initialEntries: [address] })}
      />
    </QueryClientProvider>,
  );
}

function submit(button: string) {
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'ada@example.com' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByRole('button', { name: button }));
}

const refuse = (status: number, code: string, message: string) =>
  Response.json({ code, message, requestId: 'r1' }, { status });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useSession.setState({ ...useSession.getInitialState(), restoring: 'done' });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('login and registration', () => {
  it('sends a visitor from the home page to the login page', async () => {
    openPage('/');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['/login', 'Log in', '/api/v1/auth/login'],
    ['/register', 'Create account', '/api/v1/auth/register'],
  ])('%s leads to the home page and stores no token', async (page, button, address) => {
    fetchMock.mockImplementation(async (input) => {
      if (input === address) return Response.json(session);
      const isBell = input === '/api/v1/reminders';
      return Response.json(isBell ? { due: [], nextAt: null } : []); // No chats yet.
    });
    openPage(page);
    expect(screen.getByText('Your Mind. Amplified.')).toBeInTheDocument();
    submit(button);

    expect(await screen.findByText('ada@example.com')).toBeInTheDocument();
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(address);
    const later = fetchMock.mock.calls.slice(1);
    expect(later.map(([input]) => input)).toContain('/api/v1/conversations');
    for (const [, init] of later)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer the-token');

    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored + document.cookie).not.toContain('the-token');
  });

  it('shows why a login failed and stays on the page', async () => {
    fetchMock.mockResolvedValue(
      refuse(401, 'INVALID_LOGIN', 'The email or password is wrong.'),
    );
    openPage('/login');
    submit('Log in');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email or password is wrong.',
    );
    expect(screen.queryByText(/session has ended/)).not.toBeInTheDocument();
  });

  it('asks for a new login when the session is over', async () => {
    useSession.getState().start(session);
    fetchMock.mockImplementation(async () => refuse(401, 'SESSION_OVER', 'Over.'));
    openPage('/');
    expect(await screen.findByText(/session has ended/)).toBeInTheDocument();
    expect(useSession.getState().session).toBeNull();
  });

  it('shows the status page without a login', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    openPage('/status');
    expect(await screen.findByText('Node.js API is not responding')).toBeInTheDocument();
  });
});
