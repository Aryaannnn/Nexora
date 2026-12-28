import type { AnswerEvent, Message, ToolUse } from '@assistant/contracts';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { AskAi } from '../src/modules/chat/chat.service.js';
import { noAccounts } from './helpers.js';

// In these tests a person's token is simply their ID. Real logins have their own tests.
export const ada = 'a'.repeat(24);
export const eve = 'e'.repeat(24);
export const tokenIsUserId = {
  ...noAccounts,
  authenticate: async (id: string) =>
    id === ada || id === eve
      ? { id, email: `${id}@example.com`, createdAt: new Date().toISOString() }
      : undefined,
};

export const timeZone = 'Asia/Kolkata';

export type Method = 'get' | 'post' | 'patch' | 'delete';

/** Calls the conversations API as Ada, or as someone else. */
export function createClient(getApp: () => Express) {
  const as = (user: string, method: Method, path = '') => {
    const address = `/api/v1/conversations${path}`;
    return request(getApp())[method](address).set('authorization', `Bearer ${user}`);
  };
  const send = (chat: string, content: string, id: string = randomUUID(), user = ada) =>
    as(user, 'post', `/${chat}/messages`).send({ id, content, timeZone });

  return {
    as,
    send,
    newChat: async (user = ada): Promise<string> => {
      const response = await as(user, 'post').expect(201);
      return response.body.id as string;
    },
    /** Sends a message, expects that it works, and returns the answer. */
    ask: async (...message: Parameters<typeof send>): Promise<Message> => {
      const last = eventsOf(await send(...message).expect(200)).at(-1);
      if (last?.type !== 'done') throw new Error(`no answer: ${JSON.stringify(last)}`);
      return last.message;
    },
    messagesIn: async (chat: string): Promise<Message[]> =>
      (await as(ada, 'get', `/${chat}/messages`).expect(200)).body as Message[],
  };
}

export function eventsOf(response: Response): AnswerEvent[] {
  expect(response.headers['content-type']).toBe('text/event-stream; charset=utf-8');
  return parseEvents(response.text);
}

export const parseEvents = (text: string): AnswerEvent[] =>
  text
    .split('\n\n')
    .filter((block) => block.startsWith('data: '))
    .map((block) => JSON.parse(block.slice('data: '.length)) as AnswerEvent);

/** An AI that always gives this answer, in these pieces. */
export const says =
  (...pieces: string[]): AskAi =>
  async (_turns, { onText }) => {
    pieces.forEach(onText);
    return { isCutOff: false };
  };

/** An AI that does what the test says, when it says so. Like the real one, it can be stopped. */
export function remoteControlledAi() {
  let onText!: (text: string) => void;
  let onTool!: (tool: ToolUse) => void;
  let finish!: () => void;
  let fail!: (error: Error) => void;
  let begin!: () => void;
  const started = new Promise<void>((resolve) => (begin = resolve));
  const ai: AskAi = (_turns, options) =>
    new Promise((resolve, reject) => {
      ({ onText, onTool } = options);
      finish = () => resolve({ isCutOff: false });
      fail = reject;
      options.stopped.addEventListener('abort', () => reject(options.stopped.reason));
      begin();
    });
  return {
    ai,
    started,
    write: (text: string) => onText(text),
    useTool: (tool: ToolUse) => onTool(tool),
    finish: () => finish(),
    fail: (error: Error) => fail(error),
  };
}
