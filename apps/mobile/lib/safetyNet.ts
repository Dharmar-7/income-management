import { useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import { apiFetch } from './api';

import {
  computeSafetyNet, type CashBalance, type CategoryAverages, type LoanRow, type RecurringRow,
  type SafetyData, type SavingRow,
} from '@income/core/safetyNet';

// Pure maths (types, defaults, computeSafetyNet, formatters) live in the shared
// package; this file keeps the phone-only parts: on-device preferences + hooks.
export * from '@income/core/safetyNet';

// ─── On-device preference stores (zero-Neon, same pattern as useJobFinder) ───

// Emergency fund override. null → use the auto estimate.
const FUND_KEY = 'velora-safety-fund';
export function useEmergencyFund() {
  const qc = useQueryClient();
  const { data: fund = null } = useQuery<number | null>({
    queryKey: ['pref', 'safetyFund'],
    queryFn: async () => {
      const v = await AsyncStorage.getItem(FUND_KEY);
      return v == null || v === '' ? null : Number(v);
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });

  async function setFund(next: number | null) {
    if (next == null || !isFinite(next)) await AsyncStorage.removeItem(FUND_KEY);
    else await AsyncStorage.setItem(FUND_KEY, String(Math.round(next)));
    qc.setQueryData(['pref', 'safetyFund'], next == null ? null : Math.round(next));
  }

  return { fund, setFund };
}

// Per-category essential/optional overrides, keyed by category NAME.
const ESSENTIAL_KEY = 'velora-essential-overrides';
export function useEssentialOverrides() {
  const qc = useQueryClient();
  const { data: overrides = {} } = useQuery<Record<string, boolean>>({
    queryKey: ['pref', 'essentialOverrides'],
    queryFn: async () => {
      const v = await AsyncStorage.getItem(ESSENTIAL_KEY);
      return v ? (JSON.parse(v) as Record<string, boolean>) : {};
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });

  async function setEssential(name: string, essential: boolean) {
    const next = { ...overrides, [name]: essential };
    await AsyncStorage.setItem(ESSENTIAL_KEY, JSON.stringify(next));
    qc.setQueryData(['pref', 'essentialOverrides'], next);
  }

  return { overrides, setEssential };
}

// The "what-if" trim set: ids of optional levers the user has toggled off to
// see their runway extend. Purely a projection — it never mutates real data.
const TRIM_KEY = 'velora-safety-trim';
export function useTrimmed() {
  const qc = useQueryClient();
  const { data: trimmed = [] } = useQuery<string[]>({
    queryKey: ['pref', 'safetyTrim'],
    queryFn: async () => {
      const v = await AsyncStorage.getItem(TRIM_KEY);
      return v ? (JSON.parse(v) as string[]) : [];
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });

  async function toggleTrim(id: string) {
    const set = new Set(trimmed);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    const next = [...set];
    await AsyncStorage.setItem(TRIM_KEY, JSON.stringify(next));
    qc.setQueryData(['pref', 'safetyTrim'], next);
  }

  return { trimmed, toggleTrim };
}

// The first-week action plan: ids of tasks the user has ticked off. The task
// list itself (labels/links) lives in the checklist component; here we only
// persist which are done, on-device.
const PLAN_KEY = 'velora-first-week-plan';
export function useFirstWeekPlan() {
  const qc = useQueryClient();
  const { data: done = [] } = useQuery<string[]>({
    queryKey: ['pref', 'firstWeekPlan'],
    queryFn: async () => {
      const v = await AsyncStorage.getItem(PLAN_KEY);
      return v ? (JSON.parse(v) as string[]) : [];
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });

  async function toggleTask(id: string) {
    const set = new Set(done);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    const next = [...set];
    await AsyncStorage.setItem(PLAN_KEY, JSON.stringify(next));
    qc.setQueryData(['pref', 'firstWeekPlan'], next);
  }

  return { done, toggleTask };
}

// ─── Non-hook loaders (shared with the home-screen widgets) ──────────────────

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

// The user's on-device Safety Net choices, read without React.
export async function readSafetyPrefs(): Promise<{
  fund: number | null; overrides: Record<string, boolean>; trimmed: string[];
}> {
  const [f, o, t] = await Promise.all([
    AsyncStorage.getItem(FUND_KEY),
    AsyncStorage.getItem(ESSENTIAL_KEY),
    AsyncStorage.getItem(TRIM_KEY),
  ]);
  const fund = f != null && f !== '' && isFinite(Number(f)) ? Number(f) : null;
  let overrides: Record<string, boolean> = {};
  let trimmed: string[] = [];
  try { overrides = o ? JSON.parse(o) : {}; } catch { /* corrupt → defaults */ }
  try { trimmed = t ? JSON.parse(t) : []; } catch { /* corrupt → defaults */ }
  return { fund, overrides, trimmed };
}

// ─── The hook screens/cards consume ──────────────────────────────────────────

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

  return {
    ...model,
    loading: q.isLoading,
    error: q.isError,
    refetch: () => q.refetch(),
    refreshing: q.isFetching,
  };
}
