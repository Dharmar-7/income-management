// "Fix names & categories" — the shapes and pure helpers live in
// @income/core/cleanup (shared with the website); this file re-exports them
// and adds the phone's AsyncStorage-backed "looks fine" store.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FINE_STORAGE, issueSig, parseFineMap, type CleanupGroup, type FineMap } from '@income/core/cleanup';

export * from '@income/core/cleanup';

const FINE_QUERY = ['cleanupLooksFine'];

export function useLooksFine() {
  const qc = useQueryClient();
  const { data: fine = {} } = useQuery<FineMap>({
    queryKey: FINE_QUERY,
    queryFn: async () => {
      try {
        return parseFineMap(await AsyncStorage.getItem(FINE_STORAGE));
      } catch {
        return {};
      }
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });

  async function save(update: (m: FineMap) => FineMap) {
    const next = update({ ...(qc.getQueryData<FineMap>(FINE_QUERY) ?? {}) });
    qc.setQueryData(FINE_QUERY, next);
    await AsyncStorage.setItem(FINE_STORAGE, JSON.stringify(next)).catch(() => undefined);
  }

  return {
    fine,
    markFine: (g: CleanupGroup) => save(m => ({ ...m, [g.merchant]: issueSig(g) })),
    unmark: (merchant: string) => save(m => { delete m[merchant]; return m; }),
  };
}
