import type { Memory } from '@assistant/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { click, createServer, openPage, session } from '../chat/chat-test-helpers';

let server: ReturnType<typeof createServer>;

beforeEach(() => {
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

const memory = (text: string, more: Partial<Memory> = {}): Memory => ({
  id: text,
  text,
  type: 'goal',
  isPaused: false,
  createdAt: '2026-12-01T12:00:00.000Z',
  changedAt: null,
  ...more,
});
/** The page's own list. The sidebar has lists too. */
const cards = () =>
  within(screen.getByRole('main'))
    .queryAllByRole('listitem')
    .map((card) => card.textContent);
const form = () => within(screen.getByRole('dialog'));
const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(form().getByLabelText(label), { target: { value } });
const requests = (method: string) =>
  server.fetch.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);
async function openMemory(...memories: Memory[]) {
  server.memories.push(...memories);
  openPage('/memory');
  await screen.findByRole('switch');
  await waitFor(() => expect(cards()).toHaveLength(memories.length));
}

describe('the Memory page', () => {
  it('says how memories are used, and shows both dates', async () => {
    await openMemory(memory('Learn', { changedAt: '2026-12-05T12:00:00.000Z' }));
    expect(screen.getByText(/can use these in its answers/)).toBeTruthy();
    expect(screen.getByText(/The text of old answers stays/)).toBeTruthy();
    expect(cards()[0]).toContain('GoalAdded 1 Dec 2026, changed 5 Dec 2026');
    expect(screen.getByText('1 of 200 memories')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Memory' })).toHaveLength(1);
    click('Account');
    expect(form().getByRole('link', { name: 'Memory' })).toBeTruthy();
  });

  it('adds one, and warns that the check for secrets has gaps', async () => {
    await openMemory();
    expect(screen.getByText('Nothing is saved.')).toBeTruthy();
    click('Add memory');
    expect(form().getByText(/cannot catch everything/)).toBeTruthy();
    fill('What should Nexora remember?', '  I like tea ');
    fireEvent.click(form().getByRole('radio', { name: 'Preference' }));
    click('Save memory');
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(server.memories).toMatchObject([{ text: 'I like tea', type: 'preference' }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows why one is refused, and keeps what was typed', async () => {
    await openMemory();
    server.state.memoryError = 'This looks like it contains a password.';
    click('Add memory');
    fill('What should Nexora remember?', 'password: x');
    click('Save memory');
    expect((await form().findByRole('alert')).textContent).toContain('a password');
    expect(form().getByDisplayValue('password: x')).toBeTruthy();
  });

  it('searches and filters without asking the server', async () => {
    await openMemory(memory('Learn Python'), memory('Tea', { type: 'preference' }));
    const before = server.fetch.mock.calls.length;
    const search = screen.getByRole('searchbox', { name: 'Search memories' });
    fireEvent.change(search, { target: { value: 'PYTH' } });
    expect(cards()).toEqual([expect.stringContaining('Learn Python')]);
    fireEvent.click(screen.getByRole('radio', { name: 'Preference' }));
    expect(screen.getByText(/No memory matches/)).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });
    expect(cards()).toEqual([expect.stringContaining('Tea')]);
    expect(server.fetch.mock.calls).toHaveLength(before);
  });

  it('edits one, but sends nothing if nothing is different', async () => {
    await openMemory(memory('Tea'));
    click('Edit: Tea');
    click('Save memory');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(requests('PATCH')).toHaveLength(0);
    click('Edit: Tea');
    fill('What should Nexora remember?', 'Coffee');
    click('Save memory');
    await screen.findByRole('button', { name: 'Edit: Coffee' });
  });

  it('pauses, resumes and deletes one', async () => {
    await openMemory(memory('Tea'));
    click('Pause: Tea');
    await screen.findByRole('button', { name: 'Resume: Tea' });
    expect(cards()[0]).toContain('Paused');
    click('Resume: Tea');
    await screen.findByRole('button', { name: 'Pause: Tea' });
    click('Delete: Tea');
    expect(server.memories).toHaveLength(1);
    click('Delete');
    await screen.findByText('Nothing is saved.');
    expect(server.memories).toHaveLength(0);
  });

  it('can be turned off: then only reading, downloading and deleting are left', async () => {
    await openMemory(memory('Tea'));
    fireEvent.click(screen.getByRole('switch', { name: 'Memory' }));
    await screen.findByText('Memory is off');
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add memory' });
    expect(add.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Edit: Tea' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause: Tea' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete: Tea' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('deletes all only after the word was typed', async () => {
    await openMemory(memory('Tea'), memory('Learn', { isPaused: true }));
    click('Delete all');
    expect(form().getByText(/All 2 memories will be gone/)).toBeTruthy();
    const button = form().getByRole<HTMLButtonElement>('button', { name: 'Delete all' });
    expect(button.disabled).toBe(true);
    fill(/to confirm/, 'yes');
    expect(button.disabled).toBe(true);
    fireEvent.submit(button.closest('form')!);
    expect(requests('POST')).toHaveLength(0);
    fill(/to confirm/, 'Delete');
    fireEvent.click(button);
    await screen.findByText('Nothing is saved.');
  });

  it('downloads all of them, whatever the search shows', async () => {
    let file: Blob | undefined;
    const name = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => ((file = blob), 'blob:x'),
        revokeObjectURL: () => {},
      }),
    );
    const press = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        name(this.download);
      });
    await openMemory(memory('Tea'), memory('Learn', { isPaused: true }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search memories' }), {
      target: { value: 'Tea' },
    });
    click('Download');
    await waitFor(() => expect(name).toHaveBeenCalled());
    press.mockRestore();
    expect(name.mock.calls[0]![0]).toMatch(/^nexora-memories-\d{4}-\d\d-\d\d\.json$/);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(file!);
    });
    expect(JSON.parse(text).memories).toMatchObject([
      { text: 'Tea', type: 'goal', isPaused: false },
      { text: 'Learn', isPaused: true },
    ]);
  });
});
