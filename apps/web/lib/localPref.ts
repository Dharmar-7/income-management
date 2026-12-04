'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';

// A small per-browser preference store (localStorage + React Query), the web
// twin of the phone's AsyncStorage prefs. Same keys as the phone, but each
// device keeps its own copy: these settings are deliberately never sent to the
// server (privacy + zero database cost).

function read<T>(key: string, fallback: T, parse: (raw: string) => T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null || raw === '') return fallback;
    const value = parse(raw);
    return sameShape(value, fallback) ? value : fallback;
  } catch {
    return fallback; // private mode / corrupt value → default
  }
}

// A stored value of the wrong kind (hand-edited, or an old format) would crash
// callers that do `value.includes(…)` or `{ ...value }`, so it counts as unset.
// A null fallback (e.g. "no fund set yet") accepts anything the parser returns.
function sameShape(value: unknown, fallback: unknown): boolean {
  if (fallback === null || fallback === undefined) return true;
  if (value === null || value === undefined) return false;
  if (Array.isArray(fallback)) return Array.isArray(value);
  if (typeof fallback === 'object') return typeof value === 'object' && !Array.isArray(value);
  return typeof value === typeof fallback;
}

function write(key: string, raw: string | null) {
  try {
    if (raw == null) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
  } catch { /* storage blocked: the value still applies for this visit */ }
}

export function useLocalPref<T>(
  storageKey: string,
  fallback: T,
  opts: { parse?: (raw: string) => T; serialize?: (v: T) => string | null } = {},
) {
  const qc = useQueryClient();
  const parse = opts.parse ?? ((raw: string) => JSON.parse(raw) as T);
  const serialize = opts.serialize ?? ((v: T) => JSON.stringify(v));
  const queryKey = ['pref', storageKey];

  const { data, isLoading } = useQuery<T>({
    queryKey,
    queryFn: () => read(storageKey, fallback, parse),
    staleTime: Infinity,
    gcTime: Infinity,
    placeholderData: undefined,
  });

  function set(next: T) {
    write(storageKey, serialize(next));
    // Drop any first read still in flight, or it would land after this save
    // and put the old value back.
    void qc.cancelQueries({ queryKey });
    qc.setQueryData(queryKey, next);
  }

  // Change the value from its latest saved state (not a possibly stale render),
  // so two quick clicks both land.
  function update(fn: (current: T) => T) {
    const current = qc.getQueryData<T>(queryKey) ?? read(storageKey, fallback, parse);
    set(fn(current));
  }

  return { value: data ?? fallback, set, update, loading: isLoading };
}
