import type { SendMessage } from '@assistant/contracts';

/** What the person wrote. The time zone is added when it is sent. */
export type NewMessage = Pick<SendMessage, 'id' | 'content'>;

/** The browser chooses the ID, so a retry cannot save the same message twice. */
export const newMessage = (content: string): NewMessage => ({
  id: crypto.randomUUID(),
  content,
});
