'use client';

import { Chips } from '@/components/ui';
import { useTheme, type ThemeMode } from '@/context/ThemeContext';

// Appearance — the same three choices as the phone's Settings. "System"
// follows the computer's light/dark setting live; the moon/sun button in the
// top bar picks Light or Dark directly.
const OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '💻 System' },
  { value: 'light', label: '☀️ Light' },
  { value: 'dark', label: '🌙 Dark' },
];

export default function AppearanceSetting() {
  const { mode, setMode, theme } = useTheme();
  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-6">
      <h2 className="font-semibold text-gray-800 dark:text-gray-100">Appearance</h2>
      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 mb-4">
        {mode === 'system'
          ? `Following your system setting (${theme} right now). Saved in this browser.`
          : 'Saved in this browser.'}
      </p>
      <Chips options={OPTIONS} value={mode} onChange={setMode} />
    </section>
  );
}
