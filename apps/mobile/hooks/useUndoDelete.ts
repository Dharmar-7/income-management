import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/context/ToastContext';
import { hSuccess } from '@/lib/haptics';

const UNDO_MS = 4500;

/**
 * "Delete, with Undo" for a list screen — the same pattern as the Transactions
 * screen. `remove(item)` hides the item at once and shows an Undo toast; the
 * real (server) delete only runs when the Undo window closes. Leaving the
 * screen sends any pending deletes straight away. If the delete fails the item
 * comes back and an error toast is shown.
 *
 * Filter your list with `hidden.has(id)`. Items stay hidden after a successful
 * delete (their ids never come back), so there's no flash while the list refetches.
 */
export function useUndoDelete<T extends { id: string }>({ commit, describe, wait = UNDO_MS }: {
  /** Actually delete it (API call + cache invalidation). Throw on failure. */
  commit: (item: T) => Promise<void>;
  /** Short name for the toast, e.g. the note's title. */
  describe: (item: T) => string;
  wait?: number;
}) {
  const toast = useToast();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const pending = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; item: T }>());

  // Always call the latest commit/describe (they close over getToken etc.).
  const opts = useRef({ commit, describe });
  useEffect(() => { opts.current = { commit, describe }; });

  const unhide = useCallback((id: string) => setHidden(h => {
    if (!h.has(id)) return h;
    const n = new Set(h);
    n.delete(id);
    return n;
  }), []);

  const send = useCallback(async (id: string) => {
    const p = pending.current.get(id);
    if (!p) return; // undone, or already sent
    pending.current.delete(id);
    try {
      await opts.current.commit(p.item);
      hSuccess();
    } catch {
      unhide(id);
      toast.show(`Couldn’t delete “${opts.current.describe(p.item)}”`, { type: 'error' });
    }
  }, [toast, unhide]);

  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; }, [send]);
  useEffect(() => () => {
    // Unmount: flush every pending delete now rather than dropping it.
    for (const [id, p] of [...pending.current]) {
      clearTimeout(p.timer);
      sendRef.current(id);
    }
  }, []);

  const remove = useCallback((item: T, message?: string) => {
    if (pending.current.has(item.id)) return;
    setHidden(h => new Set(h).add(item.id));
    pending.current.set(item.id, { timer: setTimeout(() => send(item.id), wait), item });
    toast.show(message ?? `Deleted “${opts.current.describe(item)}”`, {
      actionLabel: 'Undo',
      duration: wait - 300,
      onAction: () => {
        const p = pending.current.get(item.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(item.id);
        unhide(item.id);
      },
    });
  }, [send, toast, unhide, wait]);

  return { hidden, remove };
}
