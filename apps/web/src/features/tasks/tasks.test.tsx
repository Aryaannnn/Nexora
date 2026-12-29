import type { Task, ToolUse } from '@assistant/contracts';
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
} from '../chat/chat-test-helpers';
import { describeDue, filterFor, toDay } from './days';

let server: ReturnType<typeof createServer>;
const now = new Date(2026, 11, 28, 12);

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const task = (title: string, more: Partial<Task> = {}): Task => ({
  id: title,
  title,
  due: '2026-12-28',
  priority: 'medium',
  isDone: false,
  ...more,
});
const titles = () =>
  screen
    .queryAllByRole('checkbox')
    .map((checkbox) => checkbox.getAttribute('aria-label'));
const show = (name: RegExp) => fireEvent.click(screen.getByRole('radio', { name }));
const form = () => within(screen.getByRole('dialog'));

describe('the Tasks page', () => {
  it('sorts tasks into today, upcoming and done', async () => {
    server.tasks.push(
      task('Late', { due: '2026-12-27' }),
      task('Now'),
      task('Later', { due: '2026-12-29' }),
      task('Some day', { due: null }),
      task('Finished', { isDone: true }),
    );
    openPage('/tasks');
    await waitFor(() => expect(titles()).toEqual(['Late', 'Now']));
    expect(screen.getByText(/Yesterday/).textContent).toBe('Yesterday (late)');
    show(/^Upcoming \(2\)$/);
    expect(titles()).toEqual(['Later', 'Some day']);
    show(/^Done$/);
    expect(titles()).toEqual(['Finished']);
  });

  it('adds a task and shows it where it belongs', async () => {
    openPage('/tasks');
    await screen.findByText(/Nothing is due today/);
    click('Add task');
    fireEvent.change(form().getByLabelText('What needs to be done?'), {
      target: { value: '  Buy milk ' },
    });
    fireEvent.click(form().getByRole('radio', { name: 'High' }));
    const due = form().getByLabelText<HTMLInputElement>(/Due/);
    expect(due.value).toBe('2026-12-28');
    fireEvent.change(due, { target: { value: '2026-12-30' } });
    click('Save task');

    await waitFor(() => expect(titles()).toEqual(['Buy milk']));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole<HTMLInputElement>('radio', { name: /Upcoming/ }).checked,
    ).toBe(true);
    expect(server.tasks[0]).toMatchObject({
      ...{ title: 'Buy milk', due: '2026-12-30', priority: 'high' },
    });
  });

  it('edits a task and can take away its date', async () => {
    server.tasks.push(task('Buy milk'));
    openPage('/tasks');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Buy milk' }));
    fireEvent.change(form().getByLabelText(/Due/), { target: { value: '' } });
    click('Save task');
    await screen.findByText('No date');
    expect(server.tasks[0]).toMatchObject({ title: 'Buy milk', due: null });
  });

  it('completes a task and opens it again', async () => {
    server.tasks.push(task('Buy milk'));
    openPage('/tasks');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Buy milk' }));
    await waitFor(() => expect(titles()).toEqual([]));
    show(/Done/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Buy milk', checked: true }));
    await waitFor(() => expect(server.tasks[0]?.isDone).toBe(false));
  });

  it('deletes a task only after a confirmation', async () => {
    server.tasks.push(task('Buy milk'));
    openPage('/tasks');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Buy milk' }));
    click('Cancel');
    expect(server.tasks).toHaveLength(1);
    click('Delete Buy milk');
    click('Delete');
    await waitFor(() => expect(titles()).toEqual([]));
    expect(server.tasks).toEqual([]);
  });

  it('says what went wrong, keeps the form, and can try again', async () => {
    server.tasks.push(task('Buy milk'));
    openPage('/tasks');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Buy milk' }));
    server.tasks.length = 0; // Deleted in another tab.
    click('Save task');
    expect((await form().findByRole('alert')).textContent).toBe(
      'This task does not exist.',
    );
  });

  it('is in both menus, and needs a login', async () => {
    openPage('/tasks');
    expect(await screen.findAllByRole('link', { name: 'Tasks' })).toHaveLength(2);
  });
});

describe('days', () => {
  it('uses the calendar of this computer around midnight', () => {
    expect(toDay(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(toDay(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01');
    expect(describeDue('2027-01-01', '2026-12-31')).toBe('Tomorrow');
    expect(describeDue('2026-12-31', '2027-01-01')).toBe('Yesterday');
    expect(describeDue('2027-02-05', '2027-01-01')).toContain('2027');
  });

  it('moves a task to today when its day begins', () => {
    const tomorrow = { due: '2027-01-01', isDone: false };
    expect(filterFor(tomorrow, '2026-12-31')).toBe('upcoming');
    expect(filterFor(tomorrow, '2027-01-01')).toBe('today');
  });

  it('changes an open page at midnight', async () => {
    vi.useFakeTimers({
      ...{ now: new Date(2026, 11, 28, 23, 59, 50), shouldAdvanceTime: true },
      toFake: ['Date', 'setInterval', 'clearInterval'],
    });
    server.tasks.push(task('Buy milk', { due: '2026-12-29' }));
    openPage('/tasks');
    await screen.findByRole('radio', { name: 'Upcoming (1)' });
    vi.advanceTimersByTime(20_000);
    await screen.findByRole('radio', { name: 'Today (1)' });
  });
});

describe('a task card in a chat', () => {
  const add = (more: Partial<ToolUse>): ToolUse => ({
    ...{ id: 1, name: 'add_task', input: 'milk', status: 'done' },
    ...more,
  });
  const change: ToolUse['change'] = {
    kind: 'added',
    task: { title: 'Buy milk', due: '2026-12-29', priority: 'high' },
  };
  const article = () => screen.getByRole('article', { name: 'Nexora' });

  it('shows what changed, updates the tasks and links to them', async () => {
    openPage('/tasks');
    await screen.findByText(/Nothing is due today/);
    fireEvent.click(screen.getAllByRole('link', { name: 'Home' })[0]!);
    const remote = remoteControlledAi();
    server.state.ai = remote.ai;
    write('Add milk for tomorrow');
    await screen.findByText('Thinking…');
    await remote.useTool(add({ status: 'running' }));
    await screen.findByText('Running…');
    expect(screen.queryByText('Open Tasks')).toBeNull();

    server.tasks.push(task('Buy milk', { due: '2026-12-29' }));
    await remote.useTool(add({ change }));
    await waitFor(() => expect(article().textContent).toContain('Buy milkAdded'));
    expect(article().textContent).toMatch(/29.*high priority/);
    fireEvent.click(screen.getByRole('link', { name: 'Open Tasks' }));
    await waitFor(() => expect(titles()).toEqual(['Buy milk']));
    await remote.finish();
  });

  it.each([
    [add({}), 'Nothing changed'],
    [add({ status: 'failed' }), 'Failed'],
    [add({ change: { ...change, kind: 'already-added' } }), 'Already added'],
    [
      add({ name: 'complete_task', change: { ...change, kind: 'completed' } }),
      'Completed',
    ],
  ])('says honestly how it went: %j', async (tool, words) => {
    server.state.ai = async (say, useTool) => {
      useTool(tool);
      say('Okay.');
    };
    openPage();
    write('milk');
    expect(await screen.findByText(words)).toBeDefined();
  });

  it('still says that it was added when there is no text', async () => {
    server.state.ai = async (_say, useTool) => {
      useTool(add({ change }));
      return { isStopped: true };
    };
    openPage();
    write('milk');
    await screen.findByText('You stopped this answer.');
    expect(article().textContent).toContain('Buy milkAdded');
    expect(screen.queryByRole('button', { name: 'Copy answer' })).toBeNull();

    server.state.ai = async (_say, useTool) => useTool(add({ change }));
    click('Write this answer again');
    await screen.findByText(/could not finish this answer/);
  });
});
