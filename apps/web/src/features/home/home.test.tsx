import type { Conversation, Session } from '@assistant/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/router';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { useTheme } from '../../shared/theme-store';
import { describeDay, greeting } from './dates';

const session: Session = {
  accessToken: 'the-token',
  expiresInSeconds: 900,
  user: { id: '1', email: 'ada@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
};
let chats: Conversation[];
const fetchMock = vi.fn(async (address: string, _init?: RequestInit) =>
  Response.json(address.endsWith('/reminders') ? { due: [], nextAt: null } : chats),
);

const chat = (title: string): Conversation => {
  const now = new Date().toISOString();
  return { id: title, title, createdAt: now, updatedAt: now, isAnswering: false };
};

function openPage() {
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={createMemoryRouter(routes)} />
    </QueryClientProvider>,
  );
}
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  chats = [];
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

describe('the home page', () => {
  it('greets, and shows no empty list to a new person', async () => {
    openPage();
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('How can I help you today?');
    expect(screen.getByText('Your Mind. Amplified.')).toBeInTheDocument();
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Recent chats' })).toBeNull();
  });

  it('shows the three newest chats', async () => {
    chats = ['Four', 'Three', 'Two', 'One'].map(chat);
    openPage();
    const recent = within(await screen.findByRole('region', { name: 'Recent chats' }));
    const links = recent.getAllByRole('link').map((link) => link.textContent);
    expect(links).toEqual(['FourToday', 'ThreeToday', 'TwoToday']);
  });

  it('starts a message with a card, and sends nothing yet', async () => {
    openPage();
    await screen.findByText('No chats yet.');
    click('Write code');
    expect(box().value).toBe('Write code for: ');
    expect(box()).toHaveFocus();
    expect(fetchMock.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
  });

  it('keeps what you wrote when you choose a card, or another one', async () => {
    openPage();
    await screen.findByText('No chats yet.');
    fireEvent.change(box(), { target: { value: 'biology' } });
    click('Explain something');
    click('Make a study plan');
    expect(box().value).toBe('Make a study plan for: biology');
  });

  it('puts the cursor in the message box for a new chat', async () => {
    openPage();
    await screen.findByText('No chats yet.');
    expect(box()).not.toHaveFocus();
    await act(async () =>
      fireEvent.click(screen.getByRole('link', { name: 'New chat' })),
    );
    expect(box()).toHaveFocus();
  });

  it('lets you choose a theme in your account', async () => {
    openPage();
    await screen.findByText('No chats yet.');
    click('Account');
    fireEvent.click(screen.getByRole('radio', { name: 'Carbon' }));
    expect(useTheme.getState().theme).toBe('carbon');
    expect(screen.getByRole('radio', { name: 'Carbon' })).toBeChecked();
  });
});

describe('dates', () => {
  it.each([
    [4, 'Good evening.'],
    [5, 'Good morning.'],
    [12, 'Good afternoon.'],
    [17, 'Good evening.'],
  ])('greets at %i o’clock with "%s"', (hour, expected) => {
    expect(greeting(hour)).toBe(expected);
  });

  it('names today and yesterday, also across a new year', () => {
    const now = new Date(2026, 0, 1, 0, 30);
    const at = (...parts: [number, number, number, number]) =>
      describeDay(new Date(...parts).toISOString(), now);
    expect(at(2026, 0, 1, 0)).toBe('Today');
    expect(at(2025, 11, 31, 23)).toBe('Yesterday');
    expect(at(2025, 11, 30, 23)).toContain('30');
  });
});
