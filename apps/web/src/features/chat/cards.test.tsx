import type { EmailDraft, StudyPlan, ToolUse } from '@assistant/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../shared/query-client';
import { useSession } from '../../shared/session-store';
import { toDay } from '../tasks/days';
import {
  bubbles,
  click,
  createServer,
  openPage,
  remoteControlledAi,
  session,
  write,
} from './chat-test-helpers';
import { mailLink } from './mail-link';

let server: ReturnType<typeof createServer>;
const copied = vi.fn(async (_text: string) => {});

beforeEach(() => {
  server = createServer();
  copied.mockClear();
  vi.stubGlobal('fetch', server.fetch);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: copied },
    configurable: true,
  });
  queryClient.clear();
  useSession.getState().start(session);
});
afterEach(() => vi.unstubAllGlobals());

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDay(date);
};
const email: EmailDraft = {
  to: 'ravi@example.com',
  subject: 'Heating',
  text: 'Hi Ravi,\nit is <b>cold</b>. [date]',
  version: 1,
};
const plan: StudyPlan = {
  goal: 'Learn chess',
  steps: [
    { id: 'a', title: 'Rules', due: inDays(1) },
    { id: 'b', title: 'Openings', due: inDays(2) },
  ],
  version: 1,
  status: 'waiting',
  wasAddedBefore: false,
};
const draftTool = (more: Partial<EmailDraft> = {}): ToolUse => ({
  ...{ id: 1, name: 'draft_email', input: 'Heating', status: 'done' },
  email: { ...email, ...more },
});
const planTool = (more: Partial<StudyPlan> = {}): ToolUse => ({
  ...{ id: 1, name: 'make_study_plan', input: 'Learn chess', status: 'done' },
  plan: { ...plan, ...more },
});

async function openChatWith(tool: ToolUse, content = 'It is ready.') {
  const chat = server.addChat('Test', 'Please', content);
  chat.messages[1]!.tools = [tool];
  openPage('/chats/chat-1');
  await screen.findByRole('heading', { name: 'Test' });
}
const card = (name: string) => screen.getByRole('region', { name });
const button = (name: string) => screen.queryByRole('button', { name });
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('the email card', () => {
  it('shows the draft as plain text, and says that nothing is sent', async () => {
    await openChatWith(draftTool());
    const shown = card('Email draft');
    expect(shown).toHaveTextContent('it is <b>cold</b>');
    expect(shown).toHaveTextContent('Nexora does not send emails. You send it yourself.');
    expect(shown).toHaveTextContent('Fill in the [brackets] first.');
    expect(screen.queryByRole('button', { name: /send/i, hidden: false })).toBe(
      button('Send'), // Only the one of the message box.
    );
    expect(within(shown).queryByRole('button', { name: /send/i })).toBeNull();
  });

  it('is copied, and opened in the mail app of the person', async () => {
    await openChatWith(draftTool());
    click('Copy text');
    await screen.findByText('Copied');
    expect(copied).toHaveBeenCalledWith(email.text);
    expect(screen.getByRole('link', { name: 'Open in my mail app' })).toHaveAttribute(
      'href',
      'mailto:ravi@example.com?subject=Heating&body=Hi%20Ravi%2C%0D%0Ait%20is%20%3Cb%3Ecold%3C%2Fb%3E.%20%5Bdate%5D',
    );
  });

  it('offers only Copy when the draft is too long for a link', async () => {
    await openChatWith(draftTool({ text: 'x'.repeat(2000) }));
    expect(screen.queryByRole('link', { name: 'Open in my mail app' })).toBeNull();
    expect(card('Email draft')).toHaveTextContent('too long to open in a mail app');
    expect(button('Copy text')).toBeInTheDocument();
  });

  it('saves an edit', async () => {
    await openChatWith(draftTool());
    click('Edit');
    change('Text', 'Shorter');
    click('Save draft');
    await waitFor(() => expect(button('Save draft')).toBeNull());
    expect(card('Email draft')).toHaveTextContent('Shorter');
    expect(server.cardRequests).toEqual([
      { action: 'email', body: { ...email, text: 'Shorter' } },
    ]);
  });

  it('keeps what was typed when saving fails', async () => {
    await openChatWith(draftTool());
    server.state.cardError = 'This card was changed in the meantime.';
    click('Edit');
    change('Text', 'Mine');
    click('Save draft');
    expect(await screen.findByRole('alert')).toHaveTextContent('in the meantime');
    expect(screen.getByLabelText('Text')).toHaveValue('Mine');
  });
});

describe('the mail link', () => {
  it('cannot be given more receivers by the text', () => {
    const link = mailLink({
      to: 'a@b.co?cc=c@d.co',
      subject: 'x&bcc=e@f.co',
      text: '#?&',
    });
    expect(link).toBe(
      'mailto:a@b.co%3Fcc%3Dc%40d.co?subject=x%26bcc%3De%40f.co&body=%23%3F%26',
    );
  });

  it('counts the finished link: one Hindi letter takes nine characters', () => {
    expect(mailLink({ to: '', subject: '', text: 'a'.repeat(1800) })).toBeDefined();
    expect(mailLink({ to: '', subject: '', text: 'अ'.repeat(300) })).toBeUndefined();
    expect(mailLink({ to: '', subject: '', text: 'half an emoji \ud83d' })).toBeDefined();
  });
});

describe('the plan card', () => {
  it('is a preview, and one press adds it', async () => {
    await openChatWith(planTool());
    expect(card('Study plan')).toHaveTextContent('Not added yet');
    let answer = () => {};
    server.state.beforeCard = () => new Promise((resolve) => (answer = resolve));
    click('Add to my tasks');
    await waitFor(() => expect(button('Add to my tasks')).toBeDisabled());
    click('Add to my tasks'); // The second click of a double click.
    answer();
    await waitFor(() =>
      expect(card('Study plan')).toHaveTextContent('Added to your tasks'),
    );
    expect(button('Add to my tasks')).toBeNull();
    expect(button('Edit')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Tasks' })).toHaveAttribute(
      'href',
      '/tasks?show=upcoming',
    );
    expect(server.cardRequests).toEqual([
      {
        action: 'plan/answer',
        body: { choice: 'add', version: 1, timeZone: expect.any(String) },
      },
    ]);
  });

  it('remembers "No thanks"', async () => {
    await openChatWith(planTool());
    click('No thanks');
    await waitFor(() => expect(button('No thanks')).toBeNull());
    expect(card('Study plan')).toHaveTextContent('Not added');
    expect(button('Add to my tasks')).toBeNull();
  });

  it('lets the person change and remove steps', async () => {
    await openChatWith(planTool());
    click('Edit');
    change('Step 1', 'The rules');
    change('Date of step 1', inDays(5));
    click('Remove step 2');
    expect(button('Remove step 1')).toBeNull(); // A plan needs one step.
    click('Save plan');
    await waitFor(() => expect(button('Save plan')).toBeNull());
    expect(card('Study plan')).toHaveTextContent('Not added yet');
    const steps = [{ id: 'a', title: 'The rules', due: inDays(5) }];
    expect(server.cardRequests).toEqual([
      { action: 'plan', body: { version: 1, steps } },
    ]);

    click('Add to my tasks');
    await waitFor(() => expect(server.cardRequests).toHaveLength(2));
    expect(server.cardRequests[1]?.body).toMatchObject({ version: 2 });
  });

  it('asks for new dates when the plan is old', async () => {
    const [step] = plan.steps;
    await openChatWith(planTool({ steps: [{ ...step, due: inDays(-1) }] }));
    expect(button('Add to my tasks')).toBeDisabled();
    expect(card('Study plan')).toHaveTextContent('has a date in the past');
  });

  it('says why a choice was refused', async () => {
    await openChatWith(planTool());
    server.state.cardError = 'You already made a choice about this plan.';
    click('Add to my tasks');
    expect(await screen.findByRole('alert')).toHaveTextContent('already made a choice');
    expect(card('Study plan')).toHaveTextContent('Not added yet');
  });

  it('warns when an earlier plan for the message was added', async () => {
    await openChatWith(planTool({ wasAddedBefore: true }));
    expect(card('Study plan')).toHaveTextContent('You already added a plan');
  });
});

describe('cards and answers', () => {
  it('has buttons that work only after the answer is saved', async () => {
    server.addChat('Test', 'Hi', 'Hello');
    openPage('/chats/chat-1');
    await screen.findByRole('heading', { name: 'Test' });
    const remote = remoteControlledAi();
    server.state.ai = remote.ai;
    write('Make a plan');
    await screen.findByRole('button', { name: 'Stop' });
    await remote.useTool(planTool());
    await waitFor(() => expect(button('Add to my tasks')).toBeDisabled());
    await remote.finish();
    await waitFor(() => expect(button('Add to my tasks')).toBeEnabled());
    expect(bubbles().at(-1)).not.toContain('could not finish'); // No text is needed.
  });

  it('says that a draft was cut off, without any part of it', async () => {
    await openChatWith({ id: 1, name: 'unfinished', input: '', status: 'failed' }, '');
    expect(bubbles().at(-1)).toContain(
      'This got too long and was cut off. Ask for a shorter one.',
    );
    expect(bubbles().at(-1)).not.toContain('is saved');
    expect(screen.queryByRole('region', { name: 'Email draft' })).toBeNull();
  });

  it('asks before a new answer replaces an edited card', async () => {
    await openChatWith(draftTool({ version: 2 }));
    click('Write this answer again');
    expect(server.changes).toEqual([]);
    click('Keep it');
    expect(server.changes).toEqual([]);
    click('Write this answer again');
    click('Write a new one');
    await waitFor(() => expect(server.changes).toHaveLength(1));
  });

  it('does not ask when nothing was edited', async () => {
    await openChatWith(draftTool());
    click('Write this answer again');
    await waitFor(() => expect(server.changes).toHaveLength(1));
  });
});
