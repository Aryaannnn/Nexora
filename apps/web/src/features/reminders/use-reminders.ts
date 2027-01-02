import type { AnswerReminder, DueReminder, DueReminders } from '@assistant/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { apiGet, apiSend } from '../../shared/api-client';
import { useSession } from '../../shared/session-store';
import { tasksKey } from '../tasks/use-tasks';

const OFTEN_MS = 30_000;
const SOONEST_MS = 1000;

/** Begins like the key of the tasks, so whatever refreshes them refreshes the bell too. */
const keyFor = (userId: string | undefined) => [...tasksKey(userId), 'reminders'];

/**
 * What has come and waits for an answer. Looks again at the moment when the next one
 * comes, and every half minute, because another tab or device may have changed something.
 */
export function useReminders() {
  const userId = useSession((state) => state.session?.user.id);
  return useQuery({
    queryKey: keyFor(userId),
    queryFn: ({ signal }) => apiGet<DueReminders>('/reminders', signal),
    enabled: userId !== undefined,
    retry: false,
    refetchInterval: ({ state }) => {
      const nextAt = state.data?.nextAt;
      if (!nextAt) return OFTEN_MS;
      const left = Date.parse(nextAt) - Date.now() + 100;
      return Math.min(OFTEN_MS, Math.max(left, SOONEST_MS));
    },
    refetchIntervalInBackground: true, // That is when a notification helps most.
  });
}

/** When a reminder comes or goes, the Tasks page shows its next time. */
export function useFreshTasks(due: DueReminder[] | undefined): void {
  const client = useQueryClient();
  const userId = useSession((state) => state.session?.user.id);
  const ids = due?.map(({ id }) => id).join();
  useEffect(() => {
    if (ids === undefined) return;
    void client.invalidateQueries({ queryKey: tasksKey(userId), exact: true });
  }, [client, userId, ids]);
}

export function useAnswerReminder() {
  const client = useQueryClient();
  const key = keyFor(useSession((state) => state.session?.user.id));
  return useMutation({
    mutationFn: ({ id, action }: AnswerReminder & { id: string }) =>
      apiSend<DueReminders>('POST', `/reminders/${id}/answer`, { action }),
    onSuccess: async (left) => {
      await client.cancelQueries({ queryKey: key }); // An older look could bring it back.
      client.setQueryData(key, left);
    },
    onError: () => client.invalidateQueries({ queryKey: key }),
  });
}
