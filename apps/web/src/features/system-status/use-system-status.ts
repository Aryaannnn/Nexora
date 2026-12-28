import type { HealthReport } from '@assistant/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../shared/api-client';

/** Server state: TanStack Query fetches it, caches it and refreshes it. */
export function useSystemStatus() {
  return useQuery({
    queryKey: ['system-status'],
    queryFn: ({ signal }) => apiGet<HealthReport>('/status', signal),
    refetchInterval: 10_000,
    // The page refreshes every 10 seconds anyway, so show a failure at once.
    retry: false,
  });
}
