import type { Memory, MemoryCard, Message, ToolUse } from '@assistant/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import {
  click,
  createServer,
  openPage,
  remoteControlledAi,
  session,
  write,
} from './chat-test-helpers';

let server: ReturnType<typeof createServer>;
beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

const memory = (id: string, more: Partial<Memory> = {}): Memory => ({
  ...{ id, text: `I like ${id}`, type: 'preference', isPaused: false },
  ...{ createdAt: '2025-12-01T12:00:00.000Z', changedAt: null, ...more },
});
const suggestion = (more: Partial<MemoryCard> = {}): ToolUse => ({
  ...{ id: 1, name: 'suggest_memory', input: '', status: 'done' },
  memory: {
    ...{ status: 'waiting', text: 'I like <b>tea</b>', type: 'preference' },
    ...{ memoryId: 'tea', problem: null, ...more },
  },
});
async function openChat(answer: Partial<Message>) {
  const chat = server.addChat('Test', 'Hi', 'Here is the answer.');
  Object.assign(chat.messages[1]!, answer);
  const router = openPage('/chats/chat-1');
  await screen.findByRole('heading', { name: 'Test' });
  return router;
}
const card = () => screen.getByRole('region', { name: 'Suggested memory' });

describe('memories that were given', () => {
  it('are listed under the answer, each with a link to its place', async () => {
    server.memories.push(memory('tea'), memory('jam', { changedAt: '2026-02-01' }));
    const router = await openChat({ memories: ['tea', 'jam', 'deleted-one'] });
    expect(await screen.findByText(/2 memories were given to the model/)).toBeTruthy();
    expect(screen.getByText('We cannot know whether the model used them.')).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Memories that were given' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((one) => one.textContent),
    ).toEqual([...['I like tea', 'I like jam (you changed it later)']]);
    fireEvent.click(within(list).getByRole('link', { name: 'I like jam' }));
    expect(router.state.location.search).toBe('?show=jam');
    const marked = await screen.findByText('I like jam');
    expect(marked.closest('li')?.getAttribute('aria-current')).toBe('true');
  });

  it('show nothing if all of them were deleted, or none was given', async () => {
    await openChat({ memories: ['deleted-one'] });
    await waitFor(() =>
      expect(server.fetch.mock.calls.map(([path]) => path)).toContain('/api/v1/memories'),
    );
    expect(screen.queryByText(/given to the model/)).toBeNull();
  });
});

describe('a suggested memory', () => {
  it('is saved with one request, and then shows the saved memory', async () => {
    await openChat({ tools: [suggestion()] });
    expect(card().textContent).toContain('I like <b>tea</b>'); // Plain text.
    let go = () => {};
    server.state.beforeCard = () => new Promise((resolve) => (go = resolve));
    click('Save');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        true,
      ),
    );
    click('Save');
    go();
    await waitFor(() => expect(card().textContent).toContain('Saved'));
    await waitFor(() => expect(card().textContent).toContain('I like <b>tea</b>'));
    expect(server.cardRequests).toEqual([
      {
        action: 'memory/answer',
        body: {
          ...{ choice: 'save', memoryId: 'tea' },
          ...{ text: 'I like <b>tea</b>', type: 'preference' },
        },
      },
    ]);
  });

  it('can be edited first', async () => {
    await openChat({ tools: [suggestion()] });
    click('Edit');
    fireEvent.change(screen.getByRole('textbox', { name: 'Memory' }), {
      target: { value: ' I like green tea ' },
    });
    fireEvent.click(screen.getByRole('radio', { name: 'About me' }));
    click('Save');
    await waitFor(() => expect(card().textContent).toContain('Saved'));
    expect(server.memories[0]).toMatchObject({
      text: 'I like green tea',
      type: 'about-me',
    });
  });

  it('goes away with "No thanks", and says why something failed', async () => {
    await openChat({ tools: [suggestion()] });
    server.state.cardError = 'Memory is off.';
    click('Save');
    expect((await within(card()).findByRole('alert')).textContent).toBe('Memory is off.');
    server.state.cardError = undefined;
    click('No thanks');
    await waitFor(() => expect(card().textContent).toBe('MemoryNot saved'));
    expect(server.memories).toEqual([]);
  });

  it('says "Deleted" when its memory is gone', async () => {
    await openChat({ tools: [suggestion({ status: 'saved', text: '' })] });
    await waitFor(() => expect(card().textContent).toContain('Deleted'));
    expect(within(card()).queryByRole('link')).toBeNull();
  });

  it('explains why there is nothing to save, without a button', async () => {
    const refused = { status: 'refused', text: '' } as const;
    await openChat({
      tools: [suggestion({ ...refused, problem: 'secret', memoryId: null })],
    });
    expect(card().textContent).toContain('looks like a password');
    expect(within(card()).queryByRole('button')).toBeNull();
    expect(within(card()).getByRole('link').getAttribute('href')).toBe('/memory');
  });

  it('comes after the answer, and waits until the answer is finished', async () => {
    const remote = remoteControlledAi();
    server.state.ai = remote.ai;
    openPage('/');
    await screen.findByRole('textbox', { name: 'Message' });
    write('I like tea');
    await waitFor(() => expect(server.sent).toHaveLength(1));
    await remote.useTool(suggestion());
    await remote.show('Nice.');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    const text = screen.getByText('Nice.');
    expect(text.compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await remote.finish();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
  });
});

it('"Forget …" shows a link to the Memory page', async () => {
  await openChat({
    tools: [{ id: 1, name: 'memory_page', input: '', status: 'done' }],
  });
  expect(screen.getByRole('link', { name: 'Memory page' }).getAttribute('href')).toBe(
    '/memory',
  );
  expect(screen.getByText(/Nothing was deleted/)).toBeTruthy();
});
