import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import {
  bubbles,
  click,
  createServer,
  openPage,
  remoteControlledAi,
  says,
  session,
} from './chat-test-helpers';
import { browserTimeZone } from './time-zone';

const AGAIN = 'Write this answer again';
const timeZone = browserTimeZone();
let server: ReturnType<typeof createServer>;

beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

/** Opens a chat with these messages: question, answer, question, answer. */
async function openChat() {
  const chat = server.addChat('Test', 'Best soup?', 'Tomato.', 'Why?', 'It is red.');
  openPage('/chats/chat-1');
  await screen.findByRole('heading', { name: 'Test' });
  return chat;
}
function useRemoteAi() {
  const remote = remoteControlledAi();
  server.state.ai = remote.ai;
  return remote;
}
const buttons = (name: string) => screen.queryAllByRole('button', { name });
const form = () =>
  screen.queryByRole<HTMLTextAreaElement>('textbox', { name: 'Edit message' });
const allMessages = ['Best soup?', 'Tomato.', 'Why?', 'It is red.'];

describe('copying a message', () => {
  it('copies answers as they were written, and your own messages', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    server.addChat('Test', 'Hi', '**Hello**');
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Test' });
    await act(async () => click('Copy answer'));
    await act(async () => click('Copy message'));
    expect(writeText.mock.calls).toEqual([['**Hello**'], ['Hi']]);
  });
});

describe('writing an answer again', () => {
  it('is offered for the last answer only', async () => {
    await openChat();
    expect(buttons(AGAIN)).toHaveLength(1);
    expect(screen.getAllByRole('article').at(-1)).toContainElement(buttons(AGAIN)[0]!);
  });

  it('shows the new answer in the place of the old one', async () => {
    await openChat();
    const remote = useRemoteAi();
    click(AGAIN);
    expect(await screen.findByText('Thinking…')).toBeInTheDocument();
    expect(bubbles()).toEqual(allMessages.slice(0, 3));
    // Nothing can be changed meanwhile.
    expect([...buttons(AGAIN), ...buttons('Edit message')]).toEqual([]);

    await remote.show('Because it');
    await remote.show(' is warm.');
    await remote.finish();
    await waitFor(() => expect(buttons(AGAIN)).toHaveLength(1));
    expect(bubbles()).toEqual([...allMessages.slice(0, 3), 'Because it is warm.']);
    expect(server.changes).toEqual([
      { messageId: 'Test-3', change: 'regenerate', timeZone },
    ]);
  });

  it('brings the old answer back when it fails, and can be tried again', async () => {
    await openChat();
    const remote = useRemoteAi();
    click(AGAIN);
    await screen.findByRole('button', { name: 'Stop' });
    await remote.show('Because');
    await remote.fail(new Error('The AI could not answer.'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The AI could not answer. Your old answer is still here.',
    );
    expect(bubbles()).toEqual(allMessages);

    server.state.ai = says('Because it is warm.');
    click('Try again');
    await waitFor(() => expect(bubbles().at(-1)).toBe('Because it is warm.'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('can be stopped, and keeps the new text so far', async () => {
    await openChat();
    const remote = useRemoteAi();
    click(AGAIN);
    await screen.findByRole('button', { name: 'Stop' });
    await remote.show('Because');
    click('Stop');
    expect(await screen.findByText('You stopped this answer.')).toBeInTheDocument();
    expect(bubbles()).toHaveLength(4);
  });

  it('continues after a refresh, with the old answer in view', async () => {
    const chat = server.addChat('Test', 'Why?', 'It is red.');
    chat.isAnswering = true;
    openPage('/chats/chat-1');
    expect(await screen.findByText(/is writing a new answer/)).toBeInTheDocument();
    expect(bubbles()).toEqual(['Why?', 'It is red.']);
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(buttons(AGAIN)).toEqual([]);

    chat.messages[1] = { ...chat.messages[1]!, content: 'It is warm.' };
    chat.isAnswering = false;
    await waitFor(() => expect(bubbles().at(-1)).toBe('It is warm.'), { timeout: 4500 });
  }, 10_000);

  it('does not claim that the old answer is there when only the connection broke', async () => {
    await openChat();
    const remote = useRemoteAi();
    click(AGAIN);
    await screen.findByRole('button', { name: 'Stop' });
    await remote.show('Because');
    await act(async () => server.state.cutConnection());
    expect(await screen.findByText(/is writing a new answer/)).toBeInTheDocument();
    await remote.write(' it is warm.');
    await remote.finish();
    await waitFor(() => expect(bubbles().at(-1)).toBe('Because it is warm.'), {
      timeout: 4500,
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  }, 10_000);
});

describe('editing a message', () => {
  /** Opens the form for one of the two questions. */
  function edit(index: number) {
    fireEvent.click(buttons('Edit message')[index]!);
    return (text: string) => fireEvent.change(form()!, { target: { value: text } });
  }

  it('warns how many messages will go, and Cancel changes nothing', async () => {
    await openChat();
    edit(0)('Something else');
    expect(form()).toHaveAccessibleDescription(
      'The 3 messages after this one will be removed.',
    );
    click('Cancel');
    expect(bubbles()).toEqual(allMessages);
    edit(1);
    expect(form()!.value).toBe('Why?');
    expect(form()).toHaveAccessibleDescription(
      'The message after this one will be removed.',
    );
    fireEvent.keyDown(form()!, { key: 'Escape' });
    expect(form()).toBeNull();
    expect(server.changes).toEqual([]);
  });

  it('replaces the message, removes the later ones, and answers', async () => {
    await openChat();
    const remote = useRemoteAi();
    edit(0)('  Best salad? ');
    click('Replace and send');
    await screen.findByRole('button', { name: 'Stop' });
    await waitFor(() => expect(form()).toBeNull());
    expect(bubbles()).toEqual(['Best salad?']);
    await remote.show('Greek.');
    await remote.finish();
    await waitFor(() => expect(buttons(AGAIN)).toHaveLength(1));
    expect(bubbles()).toEqual(['Best salad?', 'Greek.']);
    const change = {
      messageId: 'Test-0',
      change: 'edit',
      content: 'Best salad?',
      timeZone,
    };
    expect(server.changes).toEqual([change]);
  });

  it('keeps the new text for a retry when the AI fails', async () => {
    await openChat();
    server.state.ai = async () => {
      throw new Error('The AI is not running.');
    };
    edit(0)('Best salad?');
    click('Replace and send');
    expect(await screen.findByText('The AI is not running.')).toBeInTheDocument();
    expect(bubbles()).toEqual(['Best salad?']);

    server.state.ai = says('Greek.');
    click('Try again');
    await waitFor(() => expect(bubbles()).toEqual(['Best salad?', 'Greek.']));
    expect(server.sent).toEqual([{ id: 'Test-0', content: 'Best salad?', timeZone }]);
  });

  it('loses nothing when the server cannot be reached', async () => {
    await openChat();
    server.state.isOffline = true;
    edit(0)('Best salad?');
    click('Replace and send');
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be reached');
    expect(form()!.value).toBe('Best salad?');
    expect(bubbles()).toEqual(allMessages.slice(1)); // The form replaces the first one.
    expect(server.chats[0]!.messages).toHaveLength(4);

    click('Cancel');
    edit(0); // Opened again, it starts fresh.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not send an empty text', async () => {
    await openChat();
    edit(0)('   ');
    expect(screen.getByRole('button', { name: 'Replace and send' })).toBeDisabled();
  });
});
