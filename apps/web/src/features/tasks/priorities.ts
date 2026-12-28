import type { Task } from '@assistant/contracts';

export const PRIORITIES: Record<Task['priority'], string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};
