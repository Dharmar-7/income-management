'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useLocalPref } from '@/lib/localPref';
import {
  computeSafetyNet, type CashBalance, type CategoryAverages, type LoanRow, type RecurringRow, type SafetyData, type SavingRow,
} from '@income/core/safetyNet';

// Web side of the Safety Net: loads the data and this browser's choices, then
// runs the shared maths (@income/core/safetyNet). Mirrors apps/mobile/lib/safetyNet.ts.
export * from '@income/core/safetyNet';

export function useEmergencyFund() {
  const { value: fund, set } = useLocalPref<number | null>('velora-safety-fund', null, {
    parse: raw => (isFinite(Number(raw)) ? Number(raw) : null),
    serialize: v => (v == null || !isFinite(v) ? null : String(Math.round(v))),
  });
  return { fund, setFund: (next: number | null) => set(next == null || !isFinite(next) ? null : Math.round(next)) };
}

export function useEssentialOverrides() {
  const { value: overrides, set } = useLocalPref<Record<string, boolean>>('velora-essential-overrides', {});
  return { overrides, setEssential: (name: string, essential: boolean) => set({ ...overrides, [name]: essential }) };
}

function useToggleList(key: string) {
  const { value, set } = useLocalPref<string[]>(key, []);
  const toggle = (id: string) => set(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return { value, toggle };
}

export function useTrimmed() {
  const { value, toggle } = useToggleList('velora-safety-trim');
  return { trimmed: value, toggleTrim: toggle };
}

export function useFirstWeekPlan() {
  const { value, toggle } = useToggleList('velora-first-week-plan');
  return { done: value, toggleTask: toggle };
}

export async function fetchSafetyData(token: string): Promise<SafetyData> {
  const [cash, savings, loans, recurring, averages] = await Promise.all([
    apiFetch<CashBalance>('/cash/balance', token),
    apiFetch<SavingRow[]>('/savings', token),
    apiFetch<LoanRow[]>('/loans', token),
    apiFetch<RecurringRow[]>('/recurring', token),
    apiFetch<CategoryAverages>('/reports/category-averages?months=3', token),
  ]);
  return { cash, savings, loans, recurring, averages };
}

export function useSafetyNet() {
  const { getToken } = useAuth();
  const { fund: fundOverride } = useEmergencyFund();
  const { overrides } = useEssentialOverrides();
  const { trimmed } = useTrimmed();

  const q = useQuery<SafetyData>({
    queryKey: ['safety-net'],
    queryFn: async () => fetchSafetyData((await getToken())!),
    staleTime: 2 * 60 * 1000,
  });

  const model = useMemo(
    () => computeSafetyNet(q.data, fundOverride, overrides, trimmed),
    [q.data, fundOverride, overrides, trimmed],
  );

  return { ...model, loading: q.isLoading, error: q.isError, refetch: () => q.refetch(), refreshing: q.isFetching };
}

export function useEmergencyMode() {
  const { value: enabled, set } = useLocalPref<boolean>('velora-emergency-mode-enabled', false, {
    parse: raw => raw === '1',
    serialize: v => (v ? '1' : '0'),
  });
  return { enabled, setEnabled: set };
}
