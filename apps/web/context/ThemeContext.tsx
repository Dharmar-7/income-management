'use client';

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';

// Appearance, like the phone's Settings: System / Light / Dark.
// Saved in this browser under 'velora-theme' as 'light' or 'dark'; "System" is
// stored as no value at all — which is also what older visits that never
// toggled have, so their saved choice keeps working unchanged.

type Theme = 'dark' | 'light';
export type ThemeMode = 'system' | Theme;

export const THEME_KEY = 'velora-theme';

interface ThemeContextValue {
  /** What's actually showing right now. */
  theme: Theme;
  /** What the user picked; 'system' follows the OS setting live. */
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  /** Flip to the opposite of what's showing (an explicit Light/Dark choice). */
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  mode: 'system',
  setMode: () => {},
  toggleTheme: () => {},
});

const DARK_QUERY = '(prefers-color-scheme: dark)';

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light';
}

function readMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return stored === 'dark' || stored === 'light' ? stored : 'system';
  } catch {
    return 'system';
  }
}

function apply(t: Theme) {
  document.documentElement.classList.toggle('dark', t === 'dark');
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [system, setSystem] = useState<Theme>('light');
  // Don't touch <html> until the saved choice has been read: the inline script
  // in layout.tsx already applied it before paint, and applying the 'light'
  // placeholder first would flash.
  const [ready, setReady] = useState(false);

  // Read the saved choice and the OS setting once mounted (localStorage and
  // matchMedia don't exist during the server render).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setModeState(readMode());
    setSystem(systemTheme());
    setReady(true);
  }, []);

  // Follow the OS live (it only matters while mode is 'system').
  useEffect(() => {
    const mq = typeof window !== 'undefined' ? window.matchMedia?.(DARK_QUERY) : undefined;
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystem(e.matches ? 'dark' : 'light');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const theme: Theme = mode === 'system' ? system : mode;

  useEffect(() => { if (ready) apply(theme); }, [theme, ready]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch { /* storage blocked: still applies for this visit */ }
  }, []);

  const toggleTheme = useCallback(() => setMode(theme === 'dark' ? 'light' : 'dark'), [setMode, theme]);

  return (
    <ThemeContext.Provider value={{ theme, mode, setMode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
