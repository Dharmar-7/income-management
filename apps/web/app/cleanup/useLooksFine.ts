'use client';

import { useLocalPref } from '@/lib/localPref';
import { FINE_STORAGE, issueSig, type CleanupGroup, type FineMap } from '@income/core/cleanup';

// Names the user marked "👍 Looks fine as it is" — kept in this browser only
// (same key and shape as the phone's AsyncStorage store, never synced).
export function useLooksFine() {
  const { value: fine, update } = useLocalPref<FineMap>(FINE_STORAGE, {});
  return {
    fine,
    markFine: (g: CleanupGroup) => update(m => ({ ...m, [g.merchant]: issueSig(g) })),
    unmark: (merchant: string) => update(m => {
      const next = { ...m };
      delete next[merchant];
      return next;
    }),
  };
}
