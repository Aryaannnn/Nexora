import type {
  AddMemory,
  ChangeMemory,
  Memory,
  MemorySettings,
} from '@assistant/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiSend } from '../../shared/api-client';
import { useSession } from '../../shared/session-store';
import { downloadMemories } from './download';

/** The user's ID keeps two people's memories apart in the cache. */
export const useMemoriesKey = () => [
  'memories',
  useSession((state) => state.session?.user.id),
];

export function useMemories() {
  return useQuery({
    queryKey: [...useMemoriesKey(), 'list'],
    queryFn: ({ signal }) => apiGet<Memory[]>('/memories', signal),
    retry: false,
  });
}

export function useMemorySettings() {
  return useQuery({
    queryKey: [...useMemoriesKey(), 'settings'],
    queryFn: ({ signal }) => apiGet<MemorySettings>('/memories/settings', signal),
    retry: false,
  });
}

/** Sends a change, and then loads the memories and the switch again. */
function useChange<Input, Output>(send: (input: Input) => Promise<Output>) {
  const client = useQueryClient();
  const queryKey = useMemoriesKey();
  return useMutation({
    mutationFn: send,
    // Also after a failure: another tab may have deleted it, or turned memory off.
    onSettled: () => {
      // Cards and links in old chats can be about a memory that is gone now.
      void client.invalidateQueries({ queryKey: ['chat'] });
      return client.invalidateQueries({ queryKey });
    },
  });
}

export const useSwitchMemory = () =>
  useChange((isOn: boolean) =>
    apiSend<MemorySettings>('PATCH', '/memories/settings', { isOn }),
  );

export const useAddMemory = () =>
  useChange((memory: AddMemory) => apiSend<Memory>('POST', '/memories', memory));

export const useChangeMemory = () =>
  useChange(({ id, ...changes }: ChangeMemory & { id: string }) =>
    apiSend<Memory>('PATCH', `/memories/${id}`, changes),
  );

export const useDeleteMemory = () =>
  useChange((id: string) => apiSend<void>('DELETE', `/memories/${id}`));

export const useDeleteAllMemories = () =>
  useChange((_: void) => apiSend<void>('POST', '/memories/delete-all'));

/** Asks the server again first, so that the file is complete. */
export function useDownloadMemories() {
  return useMutation({
    mutationFn: async () => downloadMemories(await apiGet<Memory[]>('/memories')),
  });
}
