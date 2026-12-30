import type {
  AnswerEvent,
  Conversation,
  EditMessage,
  Message,
  RegenerateMessage,
  SendMessage,
  Source,
  ToolUse,
} from '@assistant/contracts';
import {
  skipToken,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiGet, apiSend, apiStream } from '../../shared/api-client';
import { ApiRequestError } from '../../shared/http';
import { useSession } from '../../shared/session-store';
import { latestReceiptKey } from '../receipts/use-latest-receipt';
import { tasksKey } from '../tasks/use-tasks';
import type { NewMessage } from './new-message';
import { browserTimeZone } from './time-zone';

const CHECK_AGAIN_MS = 3000;

export interface Chat {
  conversation: Conversation;
  messages: Message[];
}

/** The three ways to ask for an answer. */
export type Sending = { chatId: string } & (
  | { action: 'send'; message: NewMessage }
  /** `onAccepted` runs when the server has saved the new text. */
  | { action: 'edit'; message: NewMessage; onAccepted: () => void }
  | { action: 'regenerate'; answer: Message }
);

/** Where a request goes, and what it says. */
function requestFor(
  sending: Sending,
): [path: string, body: SendMessage | EditMessage | RegenerateMessage] {
  const path = `/conversations/${sending.chatId}/messages`;
  const timeZone = browserTimeZone();
  if (sending.action === 'send') return [path, { ...sending.message, timeZone }];
  if (sending.action === 'regenerate') {
    return [`${path}/${sending.answer.id}/regenerate`, { timeZone }];
  }
  const { id, content } = sending.message;
  return [`${path}/${id}/edit`, { content, timeZone }];
}

/** An answer that this page receives at this moment. */
export interface LiveAnswer {
  /** False until the server has saved the question. */
  hasStarted: boolean;
  text: string;
  tools: ToolUse[];
  sources: Source[];
}

/** Names of the cached answers. The user's ID keeps two people's chats apart. */
export function useKeys() {
  const userId = useSession((state) => state.session?.user.id);
  return {
    list: ['conversations', userId],
    chat: (id: string | undefined) => ['chat', userId, id],
    live: (id: string) => ['live', userId, id],
    tasks: tasksKey(userId),
    receipt: latestReceiptKey(userId),
  };
}

/** The chats in the sidebar. */
export function useConversations() {
  return useQuery({
    queryKey: useKeys().list,
    queryFn: ({ signal }) => apiGet<Conversation[]>('/conversations', signal),
    retry: false,
  });
}

export async function loadChat(id: string, signal?: AbortSignal): Promise<Chat> {
  const path = `/conversations/${id}`;
  // In this order: once the chat is no longer "answering", the answer is saved,
  // so messages loaded after that always include it.
  const conversation = await apiGet<Conversation>(path, signal);
  const messages = await apiGet<Message[]>(`${path}/messages`, signal);
  return { conversation, messages };
}

/** One chat with its messages. */
export function useChat(id: string | undefined) {
  return useQuery({
    queryKey: useKeys().chat(id),
    queryFn: ({ signal }) => loadChat(id!, signal),
    enabled: id !== undefined,
    retry: false,
    // An answer may be on its way that this page did not ask for: it was reloaded, or
    // the question came from another tab.
    refetchInterval: ({ state }) =>
      state.data?.conversation.isAnswering ? CHECK_AGAIN_MS : false,
  });
}

/**
 * Sends or edits a message, or asks for another answer, and reads the answer as it is
 * written. It carries on when the person looks at another chat meanwhile.
 */
export function useSendMessage() {
  const client = useQueryClient();
  const keys = useKeys();
  return useMutation({
    mutationKey: ['send'],
    mutationFn: async (sending: Sending) => {
      const { chatId } = sending;
      const setLive = (answer: LiveAnswer) =>
        client.setQueryData<LiveAnswer>(keys.live(chatId), answer);
      const reading = stopReadingOnLogout();
      const [path, body] = requestFor(sending);
      let text = '';
      let tools: ToolUse[] = [];
      let sources: Source[] = [];
      try {
        for await (const event of apiStream<AnswerEvent>(path, body, reading.signal)) {
          // A piece may have been on its way when the person logged out.
          reading.signal.throwIfAborted();
          switch (event.type) {
            case 'started':
              setLive({ hasStarted: true, text, tools, sources });
              if (sending.action === 'edit') {
                // Show at once what the server has just done.
                client.setQueryData<Chat>(
                  keys.chat(chatId),
                  (chat) => chat && replaceQuestion(chat, sending.message),
                );
                sending.onAccepted();
              }
              // The question is saved, and a new chat has its title now.
              void client.invalidateQueries({ queryKey: keys.list });
              void client.invalidateQueries({ queryKey: keys.chat(chatId) });
              break;
            case 'text':
              text += event.text;
              setLive({ hasStarted: true, text, tools, sources });
              break;
            case 'source':
              // The same number again brings a better quote.
              sources = [
                ...sources.filter(({ number }) => number !== event.source.number),
                event.source,
              ].sort((a, b) => a.number - b.number);
              setLive({ hasStarted: true, text, tools, sources });
              break;
            case 'tool':
              // The same ID again means that a tool has ended.
              tools = [...tools.filter(({ id }) => id !== event.tool.id), event.tool];
              setLive({ hasStarted: true, text, tools, sources });
              // The Tasks page loads the list again, so nobody has to.
              if (event.tool.change) {
                void client.invalidateQueries({ queryKey: keys.tasks });
              }
              break;
            case 'done':
              return;
            case 'failed':
              throw new ApiRequestError(event.message, 200, event.code);
          }
        }
        // The connection broke. The server carries on, and useChat waits for the answer.
        throw new Error('the answer ended too early');
      } finally {
        reading.end();
      }
    },
    // After a failure too: the server has probably saved the question.
    onSettled: async (_answer, _error, { chatId }) => {
      void client.invalidateQueries({ queryKey: keys.list });
      // After Stop, a change may have been saved that this page never heard of.
      void client.invalidateQueries({ queryKey: keys.tasks });
      void client.invalidateQueries({ queryKey: keys.receipt });
      await client.invalidateQueries({ queryKey: keys.chat(chatId) });
      client.removeQueries({ queryKey: keys.live(chatId) });
    },
    gcTime: Infinity, // Keep an unsent message for as long as the page is open.
  });
}

/** The same change that the server makes: a new text, and nothing after it. */
function replaceQuestion(chat: Chat, { id, content }: NewMessage): Chat {
  const index = chat.messages.findIndex((message) => message.id === id);
  const question = chat.messages[index];
  if (!question) return chat;
  const messages = [...chat.messages.slice(0, index), { ...question, content }];
  return { ...chat, messages };
}

/**
 * Logging out clears all cached data. Without this, an answer that is still arriving
 * would put new private text into the empty cache.
 */
function stopReadingOnLogout() {
  const userId = useSession.getState().session?.user.id;
  const controller = new AbortController();
  const end = useSession.subscribe(({ session }) => {
    if (session?.user.id !== userId) controller.abort();
  });
  return { signal: controller.signal, end };
}

/** The answer that is arriving in a chat, if this page asked for it. */
export function useLiveAnswer(chatId: string): LiveAnswer | undefined {
  // Never loaded, only filled by useSendMessage.
  return useQuery<LiveAnswer>({ queryKey: useKeys().live(chatId), queryFn: skipToken })
    .data;
}

/** Ends the answer that is being written. The server saves the text so far. */
export function useStopAnswer(chatId: string) {
  const client = useQueryClient();
  const keys = useKeys();
  return useMutation({
    mutationFn: () => apiSend<void>('POST', `/conversations/${chatId}/stop`),
    onSettled: () => client.invalidateQueries({ queryKey: keys.chat(chatId) }),
  });
}

/** The last thing that this page asked for in a chat, and how that went. */
export function useLastSending(chatId: string | undefined) {
  const all = useMutationState({
    filters: { mutationKey: ['send'] },
    select: ({ state }) => ({
      sending: state.variables as Sending | undefined,
      status: state.status,
      error: state.error,
      submittedAt: state.submittedAt,
    }),
  });
  return all.findLast(({ sending }) => sending?.chatId === chatId);
}

export function useCreateChat() {
  const client = useQueryClient();
  const { list } = useKeys();
  return useMutation({
    mutationFn: () => apiSend<Conversation>('POST', '/conversations'),
    onSuccess: () => void client.invalidateQueries({ queryKey: list }),
  });
}

export function useRenameChat(id: string) {
  const client = useQueryClient();
  const keys = useKeys();
  return useMutation({
    mutationFn: (title: string) =>
      apiSend<Conversation>('PATCH', `/conversations/${id}`, { title }),
    onSuccess: async () => {
      void client.invalidateQueries({ queryKey: keys.list });
      await client.invalidateQueries({ queryKey: keys.chat(id) });
    },
  });
}

export function useDeleteChat(id: string) {
  const client = useQueryClient();
  const { list } = useKeys();
  return useMutation({
    mutationFn: () => apiSend<void>('DELETE', `/conversations/${id}`),
    onSuccess: () => void client.invalidateQueries({ queryKey: list }),
  });
}
