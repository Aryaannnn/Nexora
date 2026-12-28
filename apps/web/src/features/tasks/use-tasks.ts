import type { AddTask, ChangeTask, Task } from '@assistant/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiSend } from '../../shared/api-client';
import { useSession } from '../../shared/session-store';

/** The name of the cached tasks. The user's ID keeps two people's tasks apart. */
export const tasksKey = (userId: string | undefined) => ['tasks', userId];

const useKey = () => tasksKey(useSession((state) => state.session?.user.id));

export function useTasks() {
  return useQuery({
    queryKey: useKey(),
    queryFn: ({ signal }) => apiGet<Task[]>('/tasks', signal),
    retry: false,
  });
}

/** Adds a task, or changes the one with this ID. */
export function useSaveTask() {
  const client = useQueryClient();
  const key = useKey();
  return useMutation({
    mutationFn: ({ id, ...task }: (AddTask & { id?: undefined }) | SavedChange) =>
      id === undefined
        ? apiSend<Task>('POST', '/tasks', task)
        : apiSend<Task>('PATCH', `/tasks/${id}`, task),
    // Also after a failure: the task may be gone, for example deleted in another tab.
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}
type SavedChange = ChangeTask & { id: string };

export function useDeleteTask() {
  const client = useQueryClient();
  const key = useKey();
  return useMutation({
    mutationFn: (id: string) => apiSend<void>('DELETE', `/tasks/${id}`),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
}
