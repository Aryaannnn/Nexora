import type { Document, Source, ToolSearch, ToolUse } from '@assistant/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { click, createServer, openPage, session, write } from './chat-test-helpers';

let server: ReturnType<typeof createServer>;

const file = (id: string, name: string, status: Document['status'] = 'ready') => ({
  ...{ id, name, status, kind: 'pdf' as const, size: 1, problem: null },
  ...{ pageCount: 9, emptyPages: 0, createdAt: '2026-01-01T00:00:00.000Z' },
});
const source = (number: number, more: Partial<Source> = {}): Source => ({
  ...{ number, documentId: 'file-1', page: 3, name: 'handbook.pdf', kind: 'pdf' },
  ...{ quote: 'It costs <b>54</b> euros.', isDeleted: false, ...more },
});
const searched = (more: Partial<ToolSearch> = {}): ToolUse => ({
  ...{ id: 1, name: 'search_documents', input: 'Fee?', status: 'done' },
  search: {
    ...{ places: 1, files: 1, problem: null, model: 'embeddinggemma', unfinished: null },
    ...more,
  },
});

beforeEach(() => {
  server = createServer();
  server.files.push(file('file-1', 'handbook.pdf'), file('file-2', 'new.pdf', 'reading'));
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const picker = () =>
  screen.findByRole<HTMLSelectElement>('combobox', { name: 'Look in' });

/** Opens a chat with this answer. */
async function show(content: string, sources: Source[], tools = [searched()]) {
  const chat = server.addChat('Test', 'Fee?', content);
  Object.assign(chat.messages[1]!, { sources, tools });
  openPage('/chats/chat-1');
  await screen.findByRole('heading', { name: 'Test' });
}

describe('sources', () => {
  it('shows file, page and quote, and links to the page', async () => {
    await show('It is 54 [1]. In code: `a[1]`', [source(1)]);
    const list = within(await screen.findByRole('region', { name: 'Sources' }));
    const link = list.getByRole('link', { name: 'handbook.pdf, page 3' });
    expect(link).toHaveAttribute('href', '/documents/file-1?from=3');
    expect(list.getByText('“It costs <b>54</b> euros.”')).toBeInTheDocument();
    // The number in the text goes there too, but not the one in the code.
    const numbers = screen.getAllByRole('link', { name: '[1]' });
    expect(numbers).toHaveLength(1);
    expect(numbers[0]).toHaveAttribute('href', '/documents/file-1?from=3');
    expect(screen.getByText('Read 1 place')).toBeInTheDocument();
  });

  it('says when the file was deleted', async () => {
    await show('It is 54 [1].', [source(1, { quote: null, isDeleted: true })]);
    expect(await screen.findByText('This file was deleted.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /handbook|\[1\]/ })).toBeNull();
  });

  it('says when an answer has none', async () => {
    await show('I did not find it.', [], [searched({ places: 0 })]);
    expect(await screen.findByText(/has no source in your documents/)).toBeVisible();
    expect(screen.getByText('Nothing fits')).toBeInTheDocument();
  });

  it('does not say so about an answer that needed no documents', async () => {
    await show('Hello.', [], []);
    expect(await screen.findByText('Hello.')).toBeInTheDocument();
    expect(screen.queryByText(/has no source/)).toBeNull();
  });

  it('never makes other links clickable after reading a file', async () => {
    await show('See [this](https://evil.example/?q=secret) [1].', [source(1)]);
    expect(await screen.findByText(/this \(https:\/\/evil\.example/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'this' })).toBeNull();
  });

  it('appear while the answer is still being written', async () => {
    server.addChat('Test', 'Hi', 'Hello');
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Test' });
    let finish = () => {};
    server.state.ai = (writeText, useTool, cite) => {
      useTool(searched());
      cite(source(1));
      writeText('It is 54 [1].');
      return new Promise((resolve) => (finish = () => resolve()));
    };
    write('Fee?');
    expect(await screen.findByRole('region', { name: 'Sources' })).toBeInTheDocument();
    finish();
    await screen.findByRole('button', { name: 'Write this answer again' });
    expect(screen.getAllByRole('region', { name: 'Sources' })).toHaveLength(1);
  });
});

describe('problems with a search', () => {
  it('names the command, and the files that are not ready', async () => {
    const unfinished = { files: 1, done: 8, total: 40 };
    const tool = searched({ problem: 'model-missing', unfinished });
    await show('It is 54 [1].', [source(1)], [tool]);
    expect(await screen.findByText('ollama pull embeddinggemma')).toBeVisible();
    expect(screen.getByText(/1 file is still being prepared: 8 of 40/)).toBeVisible();
  });

  it('sends someone without files to the Documents page', async () => {
    await show('No files.', [], [searched({ places: 0, files: 0 })]);
    const link = await screen.findByRole('link', { name: 'Open Documents' });
    expect(link).toHaveAttribute('href', '/documents');
  });
});

describe('choosing a file', () => {
  it('goes along with the question, and stays for the next one', async () => {
    openPage('/');
    const names = within(await picker()).getAllByRole('option');
    expect(names.map(({ textContent }) => textContent)).toEqual([
      ...['Automatic: Nexora decides', 'All my files', 'handbook.pdf'],
      'new.pdf (still being read)',
    ]);
    fireEvent.change(await picker(), { target: { value: 'file-1' } });
    write('Fee?');
    expect(await screen.findByText('Looks in handbook.pdf')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Write this answer again' });
    expect(server.sent[0]).toMatchObject({ content: 'Fee?', documents: 'file-1' });

    expect(await picker()).toHaveValue('file-1');
    fireEvent.change(await picker(), { target: { value: 'auto' } });
    write('Hi');
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]).not.toHaveProperty('documents');
  });

  it('is kept by "Try again"', async () => {
    server.state.ai = async () => {
      throw new Error('Broken.');
    };
    openPage('/');
    fireEvent.change(await picker(), { target: { value: 'all' } });
    write('Fee?');
    await screen.findByText('Broken.');
    click('Try again');
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]).toEqual(server.sent[0]);
    expect(server.sent[1]?.documents).toBe('all');
  });

  it('goes back to automatic when the file is gone', async () => {
    const chat = server.addChat('Test', 'Fee?', 'It is 54.');
    chat.messages[0]!.documents = 'file-9';
    openPage('/chats/chat-1');
    expect(await screen.findByText('Looks in a file that was deleted')).toBeVisible();
    expect(await picker()).toHaveValue('auto');
  });

  it('is not shown without files', async () => {
    server.files.length = 0;
    openPage('/');
    await screen.findByRole('textbox', { name: 'Message' });
    await waitFor(() =>
      expect(server.fetch.mock.calls.flat()).toContain('/api/v1/documents'),
    );
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
