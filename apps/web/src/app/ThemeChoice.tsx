import { useId } from 'react';
import { useTheme, type Theme } from '../shared/theme-store';

const THEMES: Record<Theme, string> = { midnight: 'Midnight', carbon: 'Carbon' };

export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const name = useId();

  return (
    <fieldset className="glass flex w-fit gap-1 rounded-xl p-1">
      <legend className="sr-only">Theme</legend>
      {Object.entries(THEMES).map(([value, label]) => (
        <label
          key={value}
          className={`flex min-h-9 cursor-pointer items-center rounded-lg border px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-cyan ${theme === value ? 'border-line-bright bg-white/9 text-ink' : 'border-transparent text-soft hover:text-ink'}`}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={theme === value}
            onChange={() => setTheme(value as Theme)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
