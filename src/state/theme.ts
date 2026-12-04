// Theme toggle (PLAN.md §5a.1 "Dark mode: follows the OS + a theme toggle"). Sets html[data-theme]; viz.css does the rest.
import { useCallback, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'virle-theme';

function read(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
}

/** Call once before the first render so there is no flash of the wrong theme. */
export function initTheme(): void {
  applyTheme(read());
}

export function useTheme(): [ThemeChoice, () => void] {
  const [choice, setChoice] = useState<ThemeChoice>(read);
  const cycle = useCallback(() => {
    setChoice((c) => {
      const next: ThemeChoice = c === 'system' ? 'light' : c === 'light' ? 'dark' : 'system';
      try { localStorage.setItem(KEY, next); } catch { /* private mode: still apply */ }
      applyTheme(next);
      return next;
    });
  }, []);
  return [choice, cycle];
}
