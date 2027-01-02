'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/context/ToastContext';

// Delete with Undo, the same way the Transactions list does it: the item
// vanishes at once, a toast offers Undo, and the server delete is only sent
// when the Undo window closes. Leaving the page sends pending deletes now.

export const UNDO_MS = 6000;

interface Options<T> {
  /** Sends the real delete. Throw to report a failure. */
  commit: (item: T) => Promise<unknown>;
  /** Short name for toasts, e.g. the loan's name. */
  label: (item: T) => string;
  /** Runs after each commit (success or not) — refetch here. Awaited before the item is shown again. */
  onDone?: () => unknown;
  undoMs?: number;
}

export function useUndoDelete<T extends { id: string }>({ commit, label, onDone, undoMs = UNDO_MS }: Options<T>) {
  const toast = useToast();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const pending = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; item: T }>());

  const unhide = (id: string) => setHidden(h => {
    if (!h.has(id)) return h;
    const n = new Set(h);
    n.delete(id);
    return n;
  });

  const latest = useRef({ commit, label, onDone, toast });
  useEffect(() => { latest.current = { commit, label, onDone, toast }; });

  const send = useCallback(async (id: string) => {
    const p = pending.current.get(id);
    if (!p) return; // undone, or already sent
    pending.current.delete(id);
    const { commit: doCommit, label: name, onDone: done, toast: t } = latest.current;
    try {
      await doCommit(p.item);
      try { await done?.(); } catch { /* refetch failures show on the list */ }
    } catch (e) {
      const why = e instanceof Error && e.message ? `: ${e.message}` : '';
      t.show(`Couldn’t delete “${name(p.item)}”${why}`, { type: 'error' });
      try { await done?.(); } catch { /* ignore */ }
    } finally {
      unhide(id);
    }
  }, []);

  useEffect(() => {
    const map = pending.current;
    return () => {
      for (const [id, p] of [...map]) {
        clearTimeout(p.timer);
        send(id);
      }
    };
  }, [send]);

  const remove = useCallback((item: T, message?: string) => {
    if (pending.current.has(item.id)) return;
    setHidden(h => new Set(h).add(item.id));
    pending.current.set(item.id, { timer: setTimeout(() => send(item.id), undoMs), item });
    latest.current.toast.show(message ?? `Deleted “${latest.current.label(item)}”`, {
      actionLabel: 'Undo',
      durationMs: undoMs - 300,
      onAction: () => {
        const p = pending.current.get(item.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(item.id);
        unhide(item.id);
      },
    });
  }, [send, undoMs]);

  return { hidden, remove, isHidden: (id: string) => hidden.has(id) };
}
