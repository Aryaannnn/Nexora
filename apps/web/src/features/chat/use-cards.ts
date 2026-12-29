import type {
  AnswerMemory,
  AnswerPlan,
  EditPlan,
  EmailDraft,
  Message,
} from '@assistant/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiSend } from '../../shared/api-client';
import { browserTimeZone } from './time-zone';
import { useMemoriesKey } from '../memory/use-memories';
import { useKeys, type Chat } from './use-chat';

/** Where a card is. */
export interface CardPlace {
  chatId: string;
  messageId: string;
  toolId: number;
}

/** What a person can do with a card. It goes to our API, never to the model. */
export type CardAction =
  | { kind: 'edit-email'; draft: EmailDraft }
  | { kind: 'edit-plan'; change: EditPlan }
  | { kind: 'answer-plan'; choice: AnswerPlan['choice']; version: number }
  | { kind: 'answer-memory'; answer: AnswerMemory };

/** Without a place, nothing can be changed: an answer is still being written. */
export function useCardAction(place: CardPlace | undefined) {
  const client = useQueryClient();
  const keys = useKeys();
  const memories = useMemoriesKey();
  return useMutation({
    mutationFn: (action: CardAction) => {
      if (!place) throw new Error('the card cannot be changed now');
      const { chatId, messageId, toolId } = place;
      const path = `/conversations/${chatId}/messages/${messageId}/cards/${toolId}`;
      switch (action.kind) {
        case 'edit-email':
          return apiSend<Message>('PATCH', `${path}/email`, action.draft);
        case 'edit-plan':
          return apiSend<Message>('PATCH', `${path}/plan`, action.change);
        case 'answer-memory':
          return apiSend<Message>('POST', `${path}/memory/answer`, action.answer);
        case 'answer-plan': {
          const { choice, version } = action;
          const answer: AnswerPlan = { choice, version, timeZone: browserTimeZone() };
          return apiSend<Message>('POST', `${path}/plan/answer`, answer);
        }
      }
    },
    onSuccess: (saved) => {
      if (!place) return;
      client.setQueryData<Chat>(
        keys.chat(place.chatId),
        (chat) =>
          chat && {
            ...chat,
            messages: chat.messages.map((one) => (one.id === saved.id ? saved : one)),
          },
      );
    },
    // After a failure too: the card may have been changed in another tab.
    onSettled: (_saved, _error, { kind }) => {
      if (kind === 'answer-plan') void client.invalidateQueries({ queryKey: keys.tasks });
      if (kind === 'answer-memory') {
        void client.invalidateQueries({ queryKey: memories });
      }
      return client.invalidateQueries({ queryKey: keys.chat(place?.chatId) });
    },
  });
}
