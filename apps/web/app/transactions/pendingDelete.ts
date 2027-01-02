// Deletes started on the full transaction page, with the same Undo window as
// the list. The page navigates back to the list at once, so the timer lives
// here (module scope) instead of in a component that is about to unmount.
// The list hides these ids until the delete is sent or undone.
//
// If the tab is closed inside the Undo window the delete is simply never sent
// — the transaction stays, which is the safe way to fail.
import { useSyncExternalStore } from 'react';

type Entry = { timer: ReturnType<typeof setTimeout> };
const pending = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: ReadonlySet<string> = new Set();

function emit() {
  snapshot = new Set(pending.keys());
  for (const l of listeners) l();
}

/** Hide `id` now and run `commit` after `ms` unless it is undone first. */
export function scheduleDelete(id: string, commit: () => Promise<void> | void, ms: number) {
  cancelDelete(id);
  const timer = setTimeout(async () => {
    if (!pending.has(id)) return;
    try {
      await commit();
    } finally {
      pending.delete(id);
      emit();
    }
  }, ms);
  pending.set(id, { timer });
  emit();
}

/** Undo: stop the timer and show the row again. Returns false if already sent. */
export function cancelDelete(id: string): boolean {
  const e = pending.get(id);
  if (!e) return false;
  clearTimeout(e.timer);
  pending.delete(id);
  emit();
  return true;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

const EMPTY: ReadonlySet<string> = new Set();

/** Ids waiting out their Undo window (the list leaves them out). */
export function usePendingDeletes(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

// ── Where "Back to Transactions" goes: the list with its last filters ──────
export const LIST_QS_KEY = 'velora-tx-list-qs';

export function rememberListQuery(qs: string) {
  try { sessionStorage.setItem(LIST_QS_KEY, qs); } catch { /* storage blocked */ }
}

export function listHref(): string {
  try {
    const qs = sessionStorage.getItem(LIST_QS_KEY) ?? '';
    return qs ? `/transactions?${qs}` : '/transactions';
  } catch {
    return '/transactions';
  }
}
