import { Choice } from '../components/controls';
import { useTheme, type Theme } from '../shared/theme-store';

const THEMES: Record<Theme, string> = { midnight: 'Midnight', carbon: 'Carbon' };

export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  return <Choice label="Theme" options={THEMES} value={theme} onChange={setTheme} />;
}
