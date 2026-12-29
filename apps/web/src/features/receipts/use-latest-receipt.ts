import type { Receipt } from '@assistant/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../shared/api-client';

export const latestReceiptKey = (userId: string | undefined) => ['receipt', userId];

/** The receipt of the newest answer, in any chat. Null if there is none yet. */
export function useLatestReceipt(userId: string | undefined) {
  return useQuery({
    queryKey: latestReceiptKey(userId),
    queryFn: ({ signal }) =>
      apiGet<Receipt | null>('/conversations/latest-receipt', signal),
    retry: false,
  });
}
