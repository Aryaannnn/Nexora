import type { SendMessage } from '@assistant/contracts';

/** The browser chooses the ID, so a retry cannot save the same message twice. */
export const newMessage = (content: string): SendMessage => ({
  id: crypto.randomUUID(),
  content,
});
