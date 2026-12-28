import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pickAnswer } from '../services/assistant';
import { fromDay, greeting, toDay } from './dates';
import { ANSWERS } from './sample';
import {
  deleteMemory,
  editMessage,
  keepContext,
  regenerate,
  send,
  stop,
  useApp,
} from './store';

const start = useApp.getState();
const openChat = () => {
  const { chats, chatId } = useApp.getState();
  return chats.find(({ id }) => id === chatId)!;
};
const finish = () => vi.advanceTimersByTimeAsync(60_000);

beforeEach(() => {
  vi.useFakeTimers();
  useApp.setState({ ...start, chatId: null }, true);
});

describe('chat', () => {
  it('starts a chat with the first message and writes the whole answer', async () => {
    send('Explain how AI works');
    expect(openChat().messages.at(-1)?.status).toBe('thinking');
    await finish();
    expect(openChat().messages.at(-1)).toMatchObject({
      status: 'done',
      content: ANSWERS.ai,
    });
  });

  it('keeps the text written so far when stopped', async () => {
    send('Explain how AI works');
    await vi.advanceTimersByTimeAsync(1500);
    stop();
    await finish();
    const answer = openChat().messages.at(-1)!;
    expect(answer.status).toBe('stopped');
    expect(answer.content.length).toBeGreaterThan(20);
    expect(ANSWERS.ai.startsWith(answer.content)).toBe(true);
  });

  it('replaces only the last answer when asked again', async () => {
    send('Explain how AI works');
    await finish();
    const [question] = openChat().messages;
    regenerate(openChat().id);
    await finish();
    expect(openChat().messages).toHaveLength(2);
    expect(openChat().messages[0]).toBe(question);
  });

  it('drops everything after an edited message', async () => {
    send('Explain how AI works');
    await finish();
    send('Write some code');
    await finish();
    const { id, messages } = openChat();
    editMessage(id, messages[0]!.id, 'What should I do today?');
    await finish();
    expect(openChat().messages.map(({ content }) => content)).toEqual([
      'What should I do today?',
      ANSWERS.tasks,
    ]);
  });
});

describe('memory', () => {
  it('can bring back a deleted memory', () => {
    const before = useApp.getState().memories;
    deleteMemory(before[0]!.id);
    expect(useApp.getState().memories).toHaveLength(before.length - 1);
    useApp.getState().toasts.at(-1)?.undo?.();
    expect(useApp.getState().memories).toEqual(before);
  });

  it('moves a passing detail to the saved ones', () => {
    const [detail] = useApp.getState().context;
    keepContext(detail!.id);
    expect(useApp.getState().context).not.toContain(detail);
    expect(useApp.getState().memories).toContain(detail);
  });
});

it('greets by the time of day', () => {
  expect([3, 8, 14, 20].map(greeting)).toEqual([
    'Good evening.',
    'Good morning.',
    'Good afternoon.',
    'Good evening.',
  ]);
});

it('keeps calendar days when converting back and forth', () => {
  expect(toDay(fromDay('2026-03-29'))).toBe('2026-03-29');
});

it('has something to say about anything', () => {
  expect(pickAnswer('Good luck!')).toBe(ANSWERS.other);
});
