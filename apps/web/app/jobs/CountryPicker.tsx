'use client';

import { useMemo, useState } from 'react';
import { COUNTRIES, MAX_COUNTRIES } from '@income/core/countries';
import { Modal, primaryBtn, inputCls } from '@/components/ui';
import { useToast } from '@/context/ToastContext';

// Searchable multi-select for the Jobs location: Remote, all major markets, or
// up to MAX_COUNTRIES countries. Emits one `where` string ('remote' | 'all' |
// 'jp,kr,…') on Apply, the same value the phone's picker produces.

type Mode = 'remote' | 'all' | 'countries';

export function parseWhere(where: string): { mode: Mode; selected: string[] } {
  if (where === 'remote') return { mode: 'remote', selected: [] };
  if (where === 'all') return { mode: 'all', selected: [] };
  return { mode: 'countries', selected: where.split(',').filter(Boolean) };
}

const modeCls = (on: boolean) =>
  `px-3 py-1.5 rounded-full text-sm border transition-colors ${
    on
      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
      : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
  }`;

// Mount only while open, so each opening starts from the current `where`.
export default function CountryPicker({ where, onApply, onClose }: {
  where: string; onApply: (where: string) => void; onClose: () => void;
}) {
  const toast = useToast();
  const initial = parseWhere(where);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [selected, setSelected] = useState<string[]>(initial.selected);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(c => c.name.toLowerCase().includes(q) || c.code === q);
  }, [query]);

  function toggleCountry(code: string) {
    setMode('countries');
    if (selected.includes(code)) {
      setSelected(selected.filter(x => x !== code));
      return;
    }
    if (selected.length >= MAX_COUNTRIES) {
      toast.show(`Up to ${MAX_COUNTRIES} countries at a time`);
      return;
    }
    setSelected([...selected, code]);
  }

  function apply() {
    const next = mode === 'remote' ? 'remote'
      : mode === 'all' ? 'all'
      : (selected.length ? selected.join(',') : 'all');
    onApply(next);
    onClose();
  }

  const countryMode = mode === 'countries' && selected.length > 0;

  return (
    <Modal title="Location" subtitle="All major markets, remote only, or up to 5 countries." onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={modeCls(mode === 'all')} onClick={() => { setMode('all'); setSelected([]); }}>
          🌐 All major markets
        </button>
        <button type="button" className={modeCls(mode === 'remote')} onClick={() => { setMode('remote'); setSelected([]); }}>
          🌍 Remote
        </button>
        {countryMode && (
          <span className="ml-auto text-xs text-gray-500 dark:text-gray-400" data-testid="country-count">
            {selected.length}/{MAX_COUNTRIES} selected
          </span>
        )}
      </div>

      <input
        className={inputCls}
        placeholder="Search countries…"
        aria-label="Search countries"
        value={query}
        onChange={e => setQuery(e.target.value)}
      />

      <ul className="max-h-72 overflow-y-auto divide-y divide-gray-100 dark:divide-white/10 rounded-xl border border-gray-100 dark:border-white/10">
        {filtered.map(c => {
          const on = countryMode && selected.includes(c.code);
          return (
            <li key={c.code}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggleCountry(c.code)}
                className="w-full flex items-center gap-3 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                <span aria-hidden>{c.flag}</span>
                <span className="flex-1 text-gray-800 dark:text-gray-100">{c.name}</span>
                <span
                  aria-hidden
                  className={`w-5 h-5 rounded-md border flex items-center justify-center text-xs ${
                    on ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-gray-300 dark:border-gray-500'
                  }`}
                >
                  {on ? '✓' : ''}
                </span>
              </button>
            </li>
          );
        })}
        {filtered.length === 0 && (
          <li className="px-3 py-4 text-sm text-gray-500 dark:text-gray-400">No country matches “{query}”.</li>
        )}
      </ul>

      <button type="button" className={`w-full ${primaryBtn}`} onClick={apply}>
        {countryMode ? `Show ${selected.length} ${selected.length === 1 ? 'country' : 'countries'}` : 'Apply'}
      </button>
    </Modal>
  );
}
