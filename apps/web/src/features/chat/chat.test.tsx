import type {
  AnswerEvent,
  Conversation,
  Message,
  SendMessage,
  Session,
} from '@assistant/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/router';
import { queryClient, startCacheCleanup } from '../../shared/query-client';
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

/** Writes an answer: calls `write` for each piece, and may change the saved message. */
type Ai = (write: (text: string) => void) => Promise<Partial<Message> | void>;

const says =
  (...pieces: string[]): Ai =>
  async (write) =>
    pieces.forEach(write);

/** An AI that does what the test says, when it says so. */
function remoteControlledAi() {
  let write!: (text: string) => void;
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const ai: Ai = (writeText) =>
    new Promise<void>((resolve, reject) => {
      write = writeText;
      finish = resolve;
      fail = reject;
    });
  return {
    ai,
    write: (text: string) => act(async () => write(text)),
    /** Writes, and waits until the page shows it. */
    show: async (text: string) => {
      await act(async () => write(text));
      await waitFor(() => expect(bubbles().at(-1)).toContain(text));
    },
    finish: () => act(async () => finish()),
    fail: (error: Error) => act(async () => fail(error)),
  };
}

/** A small stand-in for our API. Tests change `ai` to decide how an answer goes. */
function createServer() {
  const chats: StoredChat[] = [];
  const sent: SendMessage[] = [];
  const state = {
    isOffline: false,
    ai: says('I am', ' Nexora.'),
    /** Breaks the connection to the browser. The answer itself goes on. */
    cutConnection: () => {},
  };
  const refuse = (status: number, message: string) =>
    Response.json({ code: 'NO', message, requestId: 'r1' }, { status });
  const withoutMessages = ({ messages: _messages, ...chat }: StoredChat) => chat;

  function addChat(title: string, ...contents: string[]): StoredChat {
    const messages = contents.map((content, index): Message => {
      const role = index % 2 === 0 ? 'user' : 'assistant';
      const flags = { isCutOff: false, isStopped: false };
      return { id: `${title}-${index}`, role, content, ...flags, createdAt: NOW };
    });
    const id = `chat-${chats.length + 1}`;
    const dates = { createdAt: NOW, updatedAt: NOW };
    const chat = { id, title, ...dates, isAnswering: false, messages };
    chats.unshift(chat);
    return chat;
  }

  const stops = new Map<string, () => void>();

  /** Answers like the real API: event by event, and finished even if nobody listens. */
  function streamAnswer(chat: StoredChat, questionId: string): Response {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({ start: (it) => void (output = it) });
    const send = (event: AnswerEvent) =>
      output?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    state.cutConnection = () => {
      output?.close();
      output = undefined;
    };

    const answer: Message = {
      id: `answer-${questionId}`,
      role: 'assistant',
      content: '',
      isCutOff: false,
      isStopped: false,
      createdAt: NOW,
    };
    const stopped = new Promise<Partial<Message>>((resolve) => {
      stops.set(chat.id, () => resolve({ isStopped: true }));
    });
    const written = state.ai((text) => {
      answer.content += text;
      send({ type: 'text', text });
    });

    chat.isAnswering = true;
    send({ type: 'started' });
    output?.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
    Promise.race([written, stopped])
      .then((changes) => {
        chat.isAnswering = false;
        const message = { ...answer, ...changes };
        chat.messages.push(message);
        send({ type: 'done', message });
      })
      .catch((error: Error) => {
        chat.isAnswering = false;
        send({ type: 'failed', code: 'AI_FAILED', message: error.message });
      })
      .finally(() => output?.close());
    const headers = { 'content-type': 'text/event-stream' };
    return new Response(body, { headers });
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
    if (part === 'stop') {
      stops.get(chat.id)?.();
      return new Response(null, { status: 204 });
    }
    if (part && method === 'POST') {
      sent.push(body);
      const { id: messageId, content } = body as SendMessage;
      if (!chat.messages.some((message) => message.id === messageId)) {
        const flags = { isCutOff: false, isStopped: false, createdAt: NOW };
        chat.messages.push({ id: messageId, content, role: 'user', ...flags });
        if (chat.title === 'New chat') chat.title = content;
      }
      return streamAnswer(chat, messageId);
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
    const remote = remoteControlledAi();
    server.state.ai = remote.ai;
    const router = openPage();
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();

    write('What is your name?');

    // The question is there at once. The first word can take a while.
    expect(await screen.findByText('Thinking…')).toBeInTheDocument();
    expect(bubbles()).toEqual(['What is your name?']);
    expect(router.state.location.pathname).toBe('/chats/chat-1');

    await remote.show('I am');
    expect(bubbles()).toEqual(['What is your name?', 'I am']);
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument();
    await remote.show(' Nexora.');
    expect(bubbles()).toEqual(['What is your name?', 'I am Nexora.']);

    fireEvent.change(box(), { target: { value: 'Next question' } });
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
    await remote.finish();
    expect(await screen.findByRole('button', { name: 'Send' })).toBeEnabled();
    expect(bubbles()).toEqual(['What is your name?', 'I am Nexora.']);
  });

  it('gets its name while the answer is still being written', async () => {
    server.state.ai = remoteControlledAi().ai;
    openPage();
    write('Plan my week');
    const link = await sidebar().findByRole('link', { name: 'Plan my week' });
    expect(link).toBeInTheDocument();
    expect(await screen.findByText('Thinking…')).toBeInTheDocument();
  });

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
    server.state.ai = async (write) => {
      write('Once upon a');
      return { isCutOff: true };
    };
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
    expect(await screen.findByText(/is still writing/)).toBeInTheDocument();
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
    click('Rename chat');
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
    click('Delete chat');
    const question = screen.getByRole('dialog', { name: 'Delete this chat forever?' });
    expect(question).toHaveTextContent('“Secret”');
    expect(server.chats).toHaveLength(1);
    click('Delete');
    expect(await sidebar().findByText('No chats yet.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('an answer that is being written', () => {
  /** Opens a chat and asks something. The test decides what the AI does. */
  async function askSomething() {
    server.addChat('Test');
    const remote = remoteControlledAi();
    server.state.ai = remote.ai;
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Test' });
    write('Tell me a story');
    await screen.findByRole('button', { name: 'Stop' });
    return remote;
  }

  it('can be stopped, and keeps the text so far', async () => {
    const remote = await askSomething();
    await remote.show('Once upon');
    click('Stop');
    expect(await screen.findByText('You stopped this answer.')).toBeInTheDocument();
    expect(bubbles()).toEqual([
      'Tell me a story',
      'Once uponYou stopped this answer.', // Two paragraphs in one bubble.
    ]);
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('goes on when stopping failed, and says so', async () => {
    const remote = await askSomething();
    server.state.isOffline = true;
    click('Stop');
    expect(await screen.findByText(/Not stopped/)).toBeInTheDocument();
    server.state.isOffline = false;
    await remote.show('Once upon');
    expect(bubbles()).toEqual(['Tell me a story', 'Once upon']);
  });

  it('can be stopped after a reload', async () => {
    const chat = server.addChat('Test', 'Are you there?');
    chat.isAnswering = true;
    openPage('/chats/chat-1');
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await waitFor(() =>
      expect(server.fetch.mock.calls.map(([address]) => address)).toContain(
        '/api/v1/conversations/chat-1/stop',
      ),
    );
  });

  it('is replaced by a retry when the AI fails halfway', async () => {
    const remote = await askSomething();
    await remote.show('Once upon');
    await remote.fail(new Error('The AI could not answer.'));
    expect(await screen.findByText('The AI could not answer.')).toBeInTheDocument();
    expect(bubbles()).toEqual(['Tell me a story']);

    server.state.ai = says('A new story');
    click('Try again');
    await waitFor(() => expect(bubbles()).toEqual(['Tell me a story', 'A new story']));
  });

  it('still arrives when only the connection broke', async () => {
    const remote = await askSomething();
    await remote.show('Once upon');
    await act(async () => server.state.cutConnection());
    expect(await screen.findByText(/is still writing/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    await remote.write(' a time');
    await remote.finish();
    await waitFor(
      () => expect(bubbles()).toEqual(['Tell me a story', 'Once upon a time']),
      { timeout: 4500 },
    );
  }, 10_000);

  it('leaves nothing in the cache after logging out', async () => {
    const stopCleanup = startCacheCleanup();
    const remote = await askSomething();
    await remote.show('My secret');
    act(() => useSession.getState().end());
    await remote.write(' plan');
    // Long enough for the late pieces to arrive, if someone were still reading.
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(screen.queryByText(/My secret/)).not.toBeInTheDocument();
    stopCleanup();
  });

  it('scrolls along only for someone who is at the bottom', async () => {
    const remote = await askSomething();
    const list = screen.getByRole('article').parentElement!.parentElement!;
    // jsdom does no layout, so the test plays the part of the growing page.
    const size = { scrollHeight: 1000, clientHeight: 400 };
    for (const name of ['scrollHeight', 'clientHeight'] as const) {
      Object.defineProperty(list, name, { get: () => size[name] });
    }
    await remote.show('One');
    expect(list.scrollTop).toBe(1000);

    list.scrollTop = 200; // The person scrolls up to read.
    fireEvent.scroll(list);
    size.scrollHeight = 1100;
    await remote.show(' two');
    expect(list.scrollTop).toBe(200);

    list.scrollTop = 690; // Back down, close enough to the end.
    fireEvent.scroll(list);
    size.scrollHeight = 1200;
    await remote.show(' three');
    expect(list.scrollTop).toBe(1200);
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

  it('can be made small, and opened again', async () => {
    server.addChat('Food');
    openPage();
    await sidebar().findByRole('link', { name: 'Food' });
    click('Close sidebar');
    expect(screen.queryByRole('navigation', { name: 'Chats' })).not.toBeInTheDocument();
    click('Open sidebar');
    expect(sidebar().getByRole('link', { name: 'Food' })).toBeInTheDocument();
  });
});

describe('the list of chats on a phone', () => {
  const list = () => screen.queryByRole('dialog', { name: 'Your chats' });

  it('opens a chat and closes itself', async () => {
    server.addChat('Food', 'Best soup?', 'Tomato.');
    openPage();
    click('Chats');
    fireEvent.click(await within(list()!).findByRole('link', { name: 'Food' }));
    await waitFor(() => expect(bubbles()).toEqual(['Best soup?', 'Tomato.']));
    expect(list()).not.toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    openPage();
    click('Chats');
    fireEvent(list()!, new Event('cancel', { cancelable: true }));
    expect(list()).not.toBeInTheDocument();
  });
});
