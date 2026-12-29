import type { Memory } from '@assistant/contracts';

export const TYPES: Record<Memory['type'], string> = {
  'about-me': 'About me',
  preference: 'Preference',
  goal: 'Goal',
  project: 'Project',
};

/** Opens the Memory page and marks this memory there. */
export const linkTo = (id: string) => `/memory?show=${id}`;

/** The API has the same two limits, and is the one that enforces them. */
export const MAX_LENGTH = 300;
export const MAX_MEMORIES = 200;
