import type { SendMessage } from '@assistant/contracts';

/** What the person wrote, and where to look for the answer. The time zone is added when it is sent. */
export type NewMessage = Pick<SendMessage, 'id' | 'content' | 'documents' | 'isSpoken'>;

/** The browser chooses the ID, so a retry cannot save the same message twice. */
export const newMessage = (content: string, documents: string): NewMessage => ({
  id: crypto.randomUUID(),
  content,
  ...(documents !== 'auto' && { documents }),
});
