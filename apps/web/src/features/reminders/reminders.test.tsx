import type { DueReminder, Reminder, Task, ToolUse } from '@assistant/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { click, createServer, openPage, session, write } from '../chat/chat-test-helpers';
import { browserTimeZone } from '../chat/time-zone';
import { notify, turnOff, turnOn } from './notifications';
import { describeReminder } from './words';

let server: ReturnType<typeof createServer>;
const now = new Date(2026, 11, 28, 12); // A Monday.

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  localStorage.clear();
  server = createServer();
  vi.stubGlobal('fetch', server.fetch);
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The real IDs have no spaces either. */
const idOf = (title: string) => title.replaceAll(' ', '-');
const due = (title: string, more: Partial<DueReminder> = {}): DueReminder => ({
  ...{ id: idOf(title), title, at: now.toISOString(), times: 1 },
  ...{ isMissed: false, isRepeating: false, ...more },
});
const reminder = (more: Partial<Reminder> = {}): Reminder => ({
  ...{ day: '2026-12-29', time: '09:00', timeZone: browserTimeZone(), weekdays: [] },
  ...more,
});
const task = (title: string, more: Partial<Task> = {}): Task => ({
  ...{ id: title, title, due: '2026-12-28', priority: 'medium', isDone: false },
  ...more,
});
const popups = () => within(screen.getByRole('region', { name: 'New reminders' }));
const dialog = () => within(screen.getByRole('dialog'));
const openBell = async () =>
  fireEvent.click((await screen.findAllByRole('button', { name: /^Reminders/ }))[0]!);

describe('what has come', () => {
  it('pops up on any page, with a number at the bell', async () => {
    server.reminders.due.push(due('Practise SQL'));
    openPage('/memory');
    expect(await popups().findByText('Practise SQL')).toBeVisible();
    expect(popups().getByText(/^Today, /)).toBeVisible();
    // In the menu of a computer and in the one of a phone.
    expect(screen.getAllByRole('button', { name: 'Reminders, 1 waiting' })).toHaveLength(
      2,
    );
  });

  it('says what was missed, and how often', async () => {
    const at = new Date(2026, 11, 27, 9).toISOString();
    const missed = { at, times: 5, isMissed: true, isRepeating: true };
    server.reminders.due.push(due('Stretch', missed));
    openPage();
    const words = await popups().findByText(/^Missed: Yesterday, .*, came 5 times$/);
    expect(words).toBeVisible();
    expect(popups().getByRole('button', { name: 'Done for now' })).toBeVisible();
  });

  it.each([
    ['Done', 'done'],
    ['10 minutes later', 'later'],
    ['Tomorrow', 'tomorrow'],
  ])('"%s" is sent to our API, and the reminder goes', async (label, action) => {
    server.reminders.due.push(due('Practise SQL'));
    openPage();
    fireEvent.click(await popups().findByRole('button', { name: label }));
    await waitFor(() => expect(popups().queryByText('Practise SQL')).toBeNull());
    expect(server.answeredReminders).toEqual([{ id: 'Practise-SQL', action }]);
    expect(screen.queryByText(/waiting/)).toBeNull();
  });

  it('closing it answers nothing: it stays at the bell', async () => {
    server.reminders.due.push(due('Practise SQL'));
    openPage();
    fireEvent.click(await popups().findByRole('button', { name: 'Close Practise SQL' }));
    expect(popups().queryByText('Practise SQL')).toBeNull();
    expect(server.answeredReminders).toEqual([]);
    await openBell();
    expect(dialog().getByText('Practise SQL')).toBeInTheDocument();
  });

  it('does not cover the page when many have come', async () => {
    server.reminders.due.push(...['A', 'B', 'C', 'D'].map((title) => due(title)));
    openPage();
    await popups().findByText('A');
    expect(popups().queryByText('C')).toBeNull();
    expect(popups().getByText(/2 more reminders are/)).toBeVisible();
    await openBell();
    expect(dialog().getAllByRole('button', { name: 'Tomorrow' })).toHaveLength(4);
  });

  it('comes by itself at its time', async () => {
    server.reminders.nextAt = new Date(now.getTime() + 300).toISOString();
    openPage();
    await screen.findByRole('region', { name: 'New reminders' });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    server.reminders.due.push(due('Practise SQL'));
    server.reminders.nextAt = null;
    expect(await popups().findByText('Practise SQL')).toBeVisible();
  });

  it('comes in voice mode too, and only after a login', async () => {
    server.reminders.due.push(due('Practise SQL'));
    openPage('/voice');
    expect(await popups().findByText('Practise SQL')).toBeVisible();
    act(() => useSession.getState().end());
    await waitFor(() => expect(screen.queryByText('Practise SQL')).toBeNull());
  });
});

describe('the list', () => {
  it('shows what comes next, soonest first', async () => {
    const at = (hour: number) => new Date(2026, 11, 29, hour).toISOString();
    server.tasks.push(
      task('Later', { reminder: reminder({ time: '18:00' }), remindsAt: at(18) }),
      task('Sooner', { reminder: reminder({ weekdays: [2] }), remindsAt: at(9) }),
      task('Without'),
    );
    openPage();
    await openBell();
    await dialog().findByText('Sooner');
    const all = dialog().getAllByRole('listitem');
    expect(all.map((one) => one.textContent)).toEqual([
      expect.stringMatching(/^SoonerTomorrow, .*, every Tue$/),
      expect.stringMatching(/^LaterTomorrow, /),
    ]);
  });
});

describe('the browser notification', () => {
  const shown = vi.fn();
  const allow = (answer: NotificationPermission) => {
    class Fake {
      static permission: NotificationPermission = 'default';
      static requestPermission = () => Promise.resolve((Fake.permission = answer));
      constructor(title: string, options: NotificationOptions) {
        shown(title, options.tag);
      }
      close = vi.fn();
    }
    vi.stubGlobal('Notification', Fake);
  };
  beforeEach(() => shown.mockClear());

  it('is off until it is allowed, and can be turned off', async () => {
    allow('granted');
    await notify([due('Practise SQL')]);
    expect(shown).not.toHaveBeenCalled();

    openPage();
    await openBell();
    fireEvent.click(dialog().getByRole('button', { name: 'Allow notifications' }));
    fireEvent.click(await dialog().findByRole('button', { name: 'Turn off' }));
    await notify([due('Practise SQL')]);
    expect(shown).not.toHaveBeenCalled();
    expect(dialog().getByRole('button', { name: 'Allow notifications' })).toBeVisible();
  });

  it('comes once, however many tabs are open', async () => {
    allow('granted');
    await turnOn();
    const one = [due('Practise SQL')];
    await Promise.all([notify(one), notify(one), notify(one)]);
    expect(shown.mock.calls).toEqual([['Practise SQL', 'Practise-SQL']]);
    // Our notes about it have no title, only IDs.
    await notify([due('My secret', { id: 'id-2' })]);
    expect(JSON.stringify({ ...localStorage })).not.toContain('secret');
  });

  it('does not come for what was missed long ago', async () => {
    allow('granted');
    await turnOn();
    await notify([due('Old', { at: new Date(2026, 11, 27).toISOString() })]);
    expect(shown).not.toHaveBeenCalled();
    turnOff();
  });

  it('says so if the browser blocks or does not know it', async () => {
    allow('denied');
    openPage();
    await openBell();
    fireEvent.click(dialog().getByRole('button', { name: 'Allow notifications' }));
    expect(await dialog().findByText(/You have blocked notifications/)).toBeVisible();
    vi.unstubAllGlobals();
    await expect(notify([due('Practise SQL')])).resolves.toBeUndefined();
  });
});

describe('the task form', () => {
  const form = dialog;
  const set = (label: string, value: string) =>
    fireEvent.change(form().getByLabelText(label), { target: { value } });
  const tick = () => fireEvent.click(form().getByRole('checkbox', { name: 'Remind me' }));
  const edit = async (title: string) =>
    fireEvent.click(await screen.findByRole('button', { name: `Edit ${title}` }));

  it('sets a reminder on chosen weekdays', async () => {
    openPage('/tasks');
    await screen.findByText(/Nothing is due today/);
    click('Add task');
    set('What needs to be done?', 'Practise SQL');
    tick();
    const save = form().getByRole('button', { name: 'Save task' });
    expect(save).toBeDisabled(); // The time is missing.
    set('Time', '18:30');
    set('Repeat', 'chosen');
    expect(save).toBeDisabled();
    click('Thursday');
    click('Monday');
    click('Save task');
    await waitFor(() => expect(server.tasks).toHaveLength(1));
    expect(server.tasks[0]).toMatchObject({
      reminder: reminder({ day: '2026-12-28', time: '18:30', weekdays: [1, 4] }),
    });
  });

  it('changes it, takes it away, and leaves it alone otherwise', async () => {
    const remindsAt = new Date(2026, 11, 29, 9).toISOString();
    const change = vi.spyOn(server, 'fetch');
    vi.stubGlobal('fetch', change);
    const sent = () =>
      change.mock.calls
        .filter(([, init]) => init?.method === 'PATCH')
        .map(([, init]) => JSON.parse(String(init?.body)) as object)
        .at(-1);
    server.tasks.push(task('SQL', { reminder: reminder(), remindsAt }));
    openPage('/tasks');
    expect(await screen.findByText(/^Tomorrow, /)).toBeVisible();

    await edit('SQL');
    set('What needs to be done?', 'SQL!');
    click('Save task');
    await waitFor(() => expect(sent()).toMatchObject({ title: 'SQL!' }));
    expect(sent()).not.toHaveProperty('reminder');

    await edit('SQL!');
    set('Repeat', 'daily');
    click('Save task');
    const daily = reminder({ weekdays: [1, 2, 3, 4, 5, 6, 7] });
    await waitFor(() => expect(sent()).toMatchObject({ reminder: daily }));

    await edit('SQL!');
    tick();
    click('Save task');
    await waitFor(() => expect(sent()).toMatchObject({ reminder: null }));
  });
});

describe('words', () => {
  it('names another time zone, but not the one here', () => {
    const here = describeReminder(reminder(), '2026-12-28');
    expect(here).toMatch(/^Tomorrow, \S+( [AP]M)?$/i);
    const there = reminder({ timeZone: 'Asia/Tokyo', weekdays: [1, 2, 3, 4, 5, 6, 7] });
    expect(describeReminder(there, '2026-12-28')).toMatch(/\(Asia\/Tokyo\), every day$/);
  });

  it('shows on the card of a chat what was set', async () => {
    const tool: ToolUse = {
      ...{ id: 1, name: 'set_reminder', input: 'SQL', status: 'done' },
      change: {
        kind: 'reminder-set',
        task: {
          ...{ title: 'Practise SQL', due: '2026-12-29', priority: 'medium' },
          reminder: reminder({ weekdays: [2, 4] }),
        },
      },
    };
    server.state.ai = async (say, useTool) => {
      useTool(tool);
      say('Okay.');
    };
    openPage();
    write('Remind me');
    expect(await screen.findByText('Reminder set')).toBeInTheDocument();
    const card = screen.getByRole('article', { name: 'Nexora' }).textContent;
    expect(card).toMatch(/Practise SQL/);
    expect(card).toMatch(/29.*2026, .*, every Tue, Thu/);
  });
});
