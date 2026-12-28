import type { Conversation, Message, SendMessage, Session } from '@assistant/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/router';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';

const session: Session = {
  accessToken: 'the-token',
  expiresInSeconds: 900,
  user: { id: '1', email: 'ada@example.com', createdAt: '2026-01-01T00:00:00.000Z' },
};
const NOW = '2026-01-01T00:00:00.000Z';

interface StoredChat extends Conversation {
  messages: Message[];
}

/** A small stand-in for our API. Tests change `ai` to decide how an answer goes. */
function createServer() {
  const chats: StoredChat[] = [];
  const sent: SendMessage[] = [];
  const state = {
    isOffline: false,
    ai: async (): Promise<Partial<Message>> => ({ content: 'I am Nexora.' }),
  };
  const refuse = (status: number, message: string) =>
    Response.json({ code: 'NO', message, requestId: 'r1' }, { status });
  const withoutMessages = ({ messages: _messages, ...chat }: StoredChat) => chat;

  function addChat(title: string, ...contents: string[]): StoredChat {
    const messages = contents.map((content, index): Message => {
      const role = index % 2 === 0 ? 'user' : 'assistant';
      return { id: `${title}-${index}`, role, content, isCutOff: false, createdAt: NOW };
    });
    const id = `chat-${chats.length + 1}`;
    const dates = { createdAt: NOW, updatedAt: NOW };
    const chat = { id, title, ...dates, isAnswering: false, messages };
    chats.unshift(chat);
    return chat;
  }

  const fetch = vi.fn(async (address: string, init?: RequestInit) => {
    if (state.isOffline) throw new TypeError('Failed to fetch');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const [, id, part] = address.replace('/api/v1/', '').split('/');

    if (!id && method === 'POST') {
      return Response.json(withoutMessages(addChat('New chat')), { status: 201 });
    }
    if (!id) return Response.json(chats.map(withoutMessages));

    const chat = chats.find((one) => one.id === id);
    if (!chat) return refuse(404, 'This chat does not exist.');
    if (part && method === 'POST') {
      sent.push(body);
      const { id: messageId, content } = body as SendMessage;
      if (!chat.messages.some((message) => message.id === messageId)) {
        const question = { id: messageId, content, isCutOff: false, createdAt: NOW };
        chat.messages.push({ ...question, role: 'user' });
        if (chat.title === 'New chat') chat.title = content;
        chat.isAnswering = true;
      }
      try {
        const answer: Message = {
          id: `answer-${messageId}`,
          role: 'assistant',
          content: '',
          isCutOff: false,
          createdAt: NOW,
          ...(await state.ai()),
        };
        chat.messages.push(answer);
        return Response.json(answer, { status: 201 });
      } catch (error) {
        return refuse(503, (error as Error).message);
      } finally {
        chat.isAnswering = false;
      }
    }
    if (part) return Response.json(chat.messages);
    if (method === 'DELETE') {
      chats.splice(chats.indexOf(chat), 1);
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH') chat.title = body.title;
    return Response.json(withoutMessages(chat));
  });
  return { state, chats, sent, addChat, fetch };
}

let server: ReturnType<typeof createServer>;

function openPage(address = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
function write(text: string) {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: 'Enter' });
}
const bubbles = () =>
  screen.queryAllByRole('article').map((bubble) => bubble.textContent);
const sidebar = () => within(screen.getByRole('navigation', { name: 'Chats' }));
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

describe('a new chat', () => {
  it('starts with the first message and shows the answer', async () => {
    let answer!: (message: Partial<Message>) => void;
    server.state.ai = () => new Promise((resolve) => (answer = resolve));
    const router = openPage();
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();

    write('What is your name?');

    // The question is there at once. The answer can take minutes.
    expect(await screen.findByText(/Nexora is writing an answer/)).toBeInTheDocument();
    expect(bubbles()).toEqual(['What is your name?']);
    expect(router.state.location.pathname).toBe('/chats/chat-1');

    fireEvent.change(box(), { target: { value: 'Next question' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();

    await act(async () => answer({ content: 'I am Nexora.' }));
    await waitFor(() =>
      expect(bubbles()).toEqual(['What is your name?', 'I am Nexora.']),
    );
    expect(screen.queryByText(/is writing an answer/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('gets its name while the answer is still being written', async () => {
    server.state.ai = () => new Promise(() => {});
    openPage();
    write('Plan my week');
    const name = { name: 'Plan my week' };
    const link = await sidebar().findByRole('link', name, { timeout: 4500 });
    expect(link).toBeInTheDocument();
    expect(screen.getByText(/Nexora is writing an answer/)).toBeInTheDocument();
  }, 10_000);

  it('keeps your text when the server cannot be reached', async () => {
    openPage();
    await screen.findByText('No chats yet.');
    server.state.isOffline = true;
    write('Hello');
    expect(await screen.findByText(/cannot be reached/)).toBeInTheDocument();
    expect(box().value).toBe('Hello');
  });

  it('does not send empty messages, or on Shift+Enter', async () => {
    openPage();
    write('   ');
    fireEvent.change(box(), { target: { value: 'One line' } });
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();
    expect(server.chats).toEqual([]);
  });
});

describe('an open chat', () => {
  it('shows its messages as plain text', async () => {
    server.addChat('Code', 'Show HTML', '<b>bold</b>\n**stars**');
    openPage('/chats/chat-1');
    expect(screen.getByText('Loading chat…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Code' })).toBeInTheDocument();
    expect(bubbles()).toEqual(['Show HTML', '<b>bold</b>\n**stars**']);
  });

  it('says when an answer was cut off', async () => {
    server.addChat('Story');
    server.state.ai = async () => ({ content: 'Once upon a', isCutOff: true });
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Story' });
    write('Tell me a story');
    expect(await screen.findByText(/reached its length limit/)).toBeInTheDocument();
  });

  it('retries a failed answer with the same message ID', async () => {
    server.addChat('Test');
    const working = server.state.ai;
    server.state.ai = async () => {
      throw new Error('The AI is not running.');
    };
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Test' });
    write('Are you there?');
    expect(await screen.findByText('The AI is not running.')).toBeInTheDocument();
    expect(bubbles()).toEqual(['Are you there?']);

    server.state.ai = working;
    click('Try again');

    await waitFor(() => expect(bubbles()).toEqual(['Are you there?', 'I am Nexora.']));
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]).toEqual(server.sent[0]);
  });

  it('can retry a message that never reached the server', async () => {
    server.addChat('Test');
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Test' });
    server.state.isOffline = true;
    write('Hello');
    expect(await screen.findByText(/cannot be reached/)).toBeInTheDocument();
    expect(bubbles()).toEqual(['Hello']);

    server.state.isOffline = false;
    click('Try again');
    await waitFor(() => expect(bubbles()).toEqual(['Hello', 'I am Nexora.']));
  });

  it('offers a retry for an unanswered question after a reload', async () => {
    server.addChat('Test', 'Are you there?');
    openPage('/chats/chat-1');
    expect(await screen.findByText(/has no answer yet/)).toBeInTheDocument();
    click('Try again');
    await waitFor(() => expect(bubbles()).toEqual(['Are you there?', 'I am Nexora.']));
    expect(server.sent).toEqual([{ id: 'Test-0', content: 'Are you there?' }]);
  });

  it('waits for an answer that was asked for before a reload', async () => {
    const chat = server.addChat('Test', 'Are you there?', 'Yes.');
    const answer = chat.messages.pop()!;
    chat.isAnswering = true;
    openPage('/chats/chat-1');
    expect(await screen.findByText(/is writing an answer/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();

    chat.messages.push(answer);
    chat.isAnswering = false;
    await waitFor(() => expect(bubbles()).toEqual(['Are you there?', 'Yes.']), {
      timeout: 4500, // The page asks again every 3 seconds.
    });
  }, 10_000);

  it('explains when it does not exist', async () => {
    openPage('/chats/of-someone-else');
    expect(await screen.findByText('This chat does not exist.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'start a new chat' })).toBeInTheDocument();
  });

  it('can be renamed', async () => {
    server.addChat('Old name');
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Old name' });
    click('Rename');
    const input = screen.getByRole('textbox', { name: 'Chat title' });
    fireEvent.change(input, { target: { value: 'New name' } });
    click('Save');
    expect(await screen.findByRole('heading', { name: 'New name' })).toBeInTheDocument();
    expect(await sidebar().findByText('New name')).toBeInTheDocument();
  });

  it('is deleted only after a second click', async () => {
    server.addChat('Secret');
    const router = openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Secret' });
    click('Delete');
    expect(screen.getByText('Delete this chat forever?')).toBeInTheDocument();
    expect(server.chats).toHaveLength(1);
    click('Delete');
    expect(await sidebar().findByText('No chats yet.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('the sidebar', () => {
  it('lists the chats and switches between them', async () => {
    server.addChat('Food', 'Best soup?', 'Tomato.');
    server.addChat('Travel', 'Best city?', 'Lisbon.');
    openPage();
    fireEvent.click(await sidebar().findByRole('link', { name: 'Food' }));
    await waitFor(() => expect(bubbles()).toEqual(['Best soup?', 'Tomato.']));
    fireEvent.click(sidebar().getByRole('link', { name: 'Travel' }));
    await waitFor(() => expect(bubbles()).toEqual(['Best city?', 'Lisbon.']));
  });

  it('can be loaded again after an error', async () => {
    server.addChat('Food');
    server.state.isOffline = true;
    openPage();
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
    server.state.isOffline = false;
    click('Load again');
    expect(await sidebar().findByRole('link', { name: 'Food' })).toBeInTheDocument();
  });

  it('opens and closes as a menu on a phone', async () => {
    openPage();
    click('Chats');
    expect(screen.getByRole('button', { name: 'Close the menu' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('button', { name: 'Close the menu' }),
    ).not.toBeInTheDocument();
  });
});
