import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'assistant-theme';

/** Opens the page anew: reads localStorage again and sets the theme on <html>. */
async function openPage() {
  vi.resetModules();
  const { startThemeSync, useTheme } = await import('./theme-store');
  startThemeSync();
  return useTheme;
}
const shown = () => document.documentElement.dataset.theme;
const save = (theme: unknown) =>
  localStorage.setItem(KEY, JSON.stringify({ state: { theme }, version: 0 }));

beforeEach(() => localStorage.clear());

describe('the theme', () => {
  it('is Midnight for a new visitor', async () => {
    await openPage();
    expect(shown()).toBe('midnight');
  });

  it.each([
    ['dark', 'midnight'],
    ['light', 'carbon'],
    ['midnight', 'midnight'],
    ['carbon', 'carbon'],
    ['pink', 'midnight'],
    [null, 'midnight'],
  ])('that was saved as %s is shown as %s', async (saved, expected) => {
    save(saved);
    await openPage();
    expect(shown()).toBe(expected);
  });

  it.each(['not JSON', 'null', '{}', '{"state":null,"version":0}', '[]'])(
    'survives a broken setting: %s',
    async (broken) => {
      localStorage.setItem(KEY, broken);
      const useTheme = await openPage();
      expect(shown()).toBe('midnight');
      expect(useTheme.getState().setTheme).toBeTypeOf('function');
    },
  );

  it('changes at once and is remembered', async () => {
    const useTheme = await openPage();
    useTheme.getState().setTheme('carbon');
    expect(shown()).toBe('carbon');
    await openPage();
    expect(shown()).toBe('carbon');
  });
});
