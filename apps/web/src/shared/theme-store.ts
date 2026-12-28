import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'midnight' | 'carbon';

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

/**
 * Finds the theme in what an earlier visit saved. Older versions saved "dark" or
 * "light", and anyone can edit localStorage, so nothing about the value is certain.
 */
function readTheme(saved: unknown): Theme {
  const theme = (saved as Partial<Record<'theme', unknown>> | undefined)?.theme;
  return theme === 'carbon' || theme === 'light' ? 'carbon' : 'midnight';
}

/** Screen-only state: the server has no interest in it, so it lives in Zustand. */
export const useTheme = create<ThemeState>()(
  persist(
    (set) => ({
      theme: 'midnight',
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: 'assistant-theme', // The key used in localStorage.
      merge: (saved, current) => ({ ...current, theme: readTheme(saved) }),
    },
  ),
);

/** Keeps <html data-theme> in step with the store. Called once, before rendering. */
export function startThemeSync(): void {
  const apply = ({ theme }: ThemeState) => {
    document.documentElement.dataset.theme = theme;
  };
  apply(useTheme.getState());
  useTheme.subscribe(apply);
}
