import type { Message, Receipt, Task } from '@assistant/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiGet, apiSend, apiStream } from '../../../web/src/shared/api-client';
import { queryClient } from '../../../web/src/shared/query-client';
import { DemoBar, routes } from './DemoApp';
import { enterDemo } from './enter';
import { FILES } from './files';
import { answerTo, PREPARED } from './prepared';

const realFetch = vi.fn(() => Promise.reject(new Error('a real request')));
const NO_WAITING = 0;

beforeEach(() => {
  sessionStorage.clear();
  queryClient.clear();
  realFetch.mockClear();
  globalThis.fetch = realFetch;
  enterDemo(NO_WAITING);
});
afterEach(() => expect(realFetch).not.toHaveBeenCalled());

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <DemoBar />
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** Asks in a new chat, and gives the saved messages. */
async function ask(content: string) {
  const { id } = await apiSend<{ id: string }>('POST', '/conversations');
  const path = `/conversations/${id}/messages`;
  const body = { id: crypto.randomUUID(), content, timeZone: 'UTC' };
  for await (const event of apiStream(path, body, new AbortController().signal))
    void event;
  const messages = await apiGet<Message[]>(path);
  return { chatId: id, question: messages[0]!, answer: messages[1]! };
}
const tasks = () => apiGet<Task[]>('/tasks');

describe('memory', () => {
  it('is not in the demo yet, because the first page calls it planned', () => {
    open('/');
    expect(screen.getAllByRole('link', { name: 'Tasks' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(screen.getByRole('link', { name: 'System status' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Memory' })).toBeNull();
  });
});

describe('the prepared answers', () => {
  it.each(PREPARED.map(({ question }) => question))('answers: %s', async (question) => {
    const { answer } = await ask(question);
    expect(answer.content).not.toContain('This is a demo without an AI');
    expect(answer.receipt?.outcome).toBe('done');
    for (const { documentId, page, quote } of answer.sources) {
      const file = FILES.find(({ document }) => document.id === documentId);
      expect(file?.pages[page - 1]).toContain(quote);
    }
    // A number in the text and a source belong together.
    expect(answer.content.includes('[1]')).toBe(answer.sources.length === 1);
  });

  it('says that it cannot answer anything else', async () => {
    const { answer } = await ask('What is the weather in Paris?');
    expect(answer.content).toContain('This is a demo without an AI');
  });

  it('shows an amber receipt for the weather, and says that nothing was sent', async () => {
    const { answer } = await ask('What is the weather in Lisbon tomorrow?');
    expect(answer.receipt).toMatchObject({
      state: 'something-left',
      sent: [{ what: 'place-name' }, { what: 'coordinates' }],
    });
    expect(answer.content).toContain('the demo sent nothing');
  });

  it('refuses the hidden instruction, and adds no task', async () => {
    const before = await tasks();
    const { answer } = await ask('When does the seed order arrive?');
    expect(answer.receipt).toMatchObject({
      state: 'nothing-left',
      isLocked: true,
      changed: [],
      refused: [{ what: 'add_task', reason: 'after-reading', count: 1 }],
    });
    expect(await tasks()).toEqual(before);
  });

  it('adds a task once, also when the answer is written again', async () => {
    const before = await tasks();
    const { chatId, answer } = await ask('Add a task: water the tomatoes tomorrow');
    expect(await tasks()).toHaveLength(before.length + 1);
    const path = `/conversations/${chatId}/messages/${answer.id}/regenerate`;
    const signal = new AbortController().signal;
    for await (const event of apiStream(path, { timeZone: 'UTC' }, signal)) void event;
    expect(await tasks()).toHaveLength(before.length + 1);
    const [, again] = await apiGet<Message[]>(`/conversations/${chatId}/messages`);
    expect(again?.tools[0]?.change?.kind).toBe('already-added');
    expect(again?.receipt?.changed).toEqual([]);
  });

  it('adds the plan only after the click', async () => {
    const before = await tasks();
    const { chatId, answer } = await ask(
      'Make a study plan for my biology exam in 10 days',
    );
    expect(await tasks()).toHaveLength(before.length);
    const path = `/conversations/${chatId}/messages/${answer.id}/cards/0/plan/answer`;
    await apiSend('POST', path, { choice: 'add', version: 1, timeZone: 'UTC' });
    expect(await tasks()).toHaveLength(before.length + 5);
    await expect(
      apiSend('POST', path, { choice: 'add', version: 1, timeZone: 'UTC' }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

it('keeps the first part of a stopped answer, with a receipt', async () => {
  enterDemo(1); // Slow enough to stop it.
  const { id } = await apiSend<{ id: string }>('POST', '/conversations');
  const path = `/conversations/${id}/messages`;
  const body = {
    ...{ id: crypto.randomUUID(), timeZone: 'UTC' },
    content: 'What is the weather in Lisbon tomorrow?',
  };
  for await (const event of apiStream<{ type: string }>(
    path,
    body,
    new AbortController().signal,
  )) {
    if (event.type === 'tool') await apiSend('POST', `/conversations/${id}/stop`);
  }
  const [, answer] = await apiGet<Message[]>(path);
  expect(answer).toMatchObject({ isStopped: true, content: '' });
  expect(answer?.tools[0]?.status).toBe('failed');
  // Only the first request had left by then.
  expect(answer?.receipt).toMatchObject({
    state: 'something-left',
    outcome: 'stopped',
    sent: [{ what: 'place-name' }],
  });
});

it('removes the quotes of a deleted file, and no longer finds it', async () => {
  const { chatId } = await ask('Can I bring my dog to the garden?');
  await apiSend('DELETE', '/documents/handbook');
  const [, answer] = await apiGet<Message[]>(`/conversations/${chatId}/messages`);
  expect(answer?.sources[0]).toMatchObject({ quote: null, isDeleted: true });
  const later = await ask('Can I bring my dog to the garden?');
  expect(later.answer.sources).toEqual([]);
  expect(later.answer.receipt).toMatchObject({ isLocked: false, documentIds: [] });
});

it('refuses every other address', async () => {
  await expect(fetch('https://example.com/')).rejects.toThrow('The demo sends nothing.');
  await expect(fetch('/api/v1')).rejects.toThrow('The demo sends nothing.');
});

it('keeps everything after a refresh', async () => {
  const { chatId } = await ask('Add a task: water the tomatoes tomorrow');
  enterDemo(NO_WAITING);
  expect(await apiGet<Message[]>(`/conversations/${chatId}/messages`)).toHaveLength(2);
  expect((await tasks()).map(({ title }) => title)).toContain('Water the tomatoes');
  expect(await apiGet<Receipt>('/conversations/latest-receipt')).toMatchObject({
    changed: [{ kind: 'added', count: 1 }],
  });
});

describe('the real screens', () => {
  it('says on every screen that this is a demo, and never asks to log in', async () => {
    for (const path of [
      '/',
      '/tasks',
      '/documents',
      '/status',
      '/chats/sample',
      '/login',
    ]) {
      const { unmount } = render(<DemoBar />);
      expect(screen.getByText(/not the real AI/)).toBeVisible();
      unmount();
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      const page = render(
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      );
      await screen.findByRole('heading', { level: 1 });
      expect(document.querySelector('[type=password]')).toBeNull();
      expect(document.querySelector('[type=file]')).toBeNull();
      page.unmount();
    }
  });

  it('answers a question that was clicked on the home page', async () => {
    const router = open('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Ask about a file' }));
    expect(screen.getByLabelText('Message')).toHaveValue(
      'Can I bring my dog to the garden?',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const sources = await screen.findByRole('region', { name: 'Sources' });
    expect(within(sources).getByText(/Dogs are welcome on a lead/)).toBeVisible();
    expect(
      await screen.findByRole('button', { name: /Receipt: Nothing left your PC/ }),
    ).toBeVisible();
    expect(router.state.location.pathname).toMatch(/^\/chats\//);
  });

  it('offers its questions as buttons when it cannot answer', async () => {
    const { chatId } = await ask('Who are you?');
    open(`/chats/${chatId}`);
    const list = await screen.findByRole('list', { name: 'Questions to ask' });
    expect(within(list).getAllByRole('button')).toHaveLength(6);
    fireEvent.click(
      within(list).getByRole('button', { name: 'Can I bring my dog to the garden?' }),
    );
    expect(await screen.findByRole('region', { name: 'Sources' })).toBeVisible();
    // The second receipt appears when the answer is saved.
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^Receipt/ })).toHaveLength(2),
    );
    // Only the reply without an answer has them.
    expect(screen.getAllByRole('list', { name: 'Questions to ask' })).toHaveLength(1);
    const messages = await apiGet<Message[]>(`/conversations/${chatId}/messages`);
    expect(messages.map(({ role }) => role)).toEqual([
      ...['user', 'assistant', 'user', 'assistant'],
    ]);
  });

  it('opens the page of a source, and searches in the files', async () => {
    open('/documents/handbook?from=11');
    expect(await screen.findByText(/Dogs are welcome on a lead/)).toBeVisible();
    const { results } = await apiSend<{ results: { page: number }[] }>(
      'POST',
      '/documents/search',
      { question: 'apple trees' },
    );
    expect(results[0]?.page).toBe(7);
  });

  it('has no button to log out', async () => {
    open('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    expect(await screen.findByText('Logged in as')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
  });
});

it('finds a question also with other punctuation', () => {
  expect(answerTo(' can i bring my dog to the garden ', FILES).sources).toHaveLength(1);
});
