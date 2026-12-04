'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useLocalPref } from '@/lib/localPref';
import { useSafetyNet } from '@/lib/safetyNet';
import type { Tx, Category } from '@income/core/brain/core';
import type { AskContext } from '@income/core/brain/ask';
import { DEFAULT_PROFILE, type MoneyProfile } from '@income/core/investCoach';

// Everything the Velora Brain reads, in one hook (web twin of
// apps/mobile/lib/brain/useBrainData.ts). Query keys match the rest of the
// website so caches are shared with the dashboard, Loans, etc.

interface HistoryResponse { from: string; months: number; truncated: boolean; transactions: Tx[] }
interface DashboardSlice {
  budgets: { data: { id: string; amount: number; spent: number; percentUsed: number; category: { name: string; icon: string } }[] };
  networth: { netWorth: number };
}
export interface BrainLoan {
  id: string; name: string; isActive: boolean; interestRate: number;
  emiAmount: number; outstandingBalance: number; remainingEmis: number;
}
export interface BrainGoal { id: string; name: string; icon: string; targetAmount: number; savedAmount: number; targetDate: string | null }

export function useBrainData() {
  const { getToken } = useAuth();
  const token = async () => (await getToken())!;

  const history = useQuery<HistoryResponse>({
    queryKey: ['tx-history', 12],
    queryFn: async () => apiFetch('/transactions/history?months=12', await token()),
    staleTime: 5 * 60_000,
  });
  const categories = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: async () => apiFetch('/transactions/categories', await token()),
    staleTime: 10 * 60_000,
  });
  const dashboard = useQuery<DashboardSlice>({
    queryKey: ['dashboard'],
    queryFn: async () => apiFetch('/dashboard/overview', await token()),
    staleTime: 2 * 60_000,
  });
  const loans = useQuery<BrainLoan[]>({
    queryKey: ['loans'],
    queryFn: async () => apiFetch('/loans', await token()),
    staleTime: 2 * 60_000,
  });
  const goals = useQuery<BrainGoal[]>({
    queryKey: ['goals'],
    queryFn: async () => apiFetch('/goals', await token()),
    staleTime: 2 * 60_000,
  });
  const safety = useSafetyNet();

  const txs = useMemo(() => history.data?.transactions ?? [], [history.data]);
  const cats = useMemo(() => categories.data ?? [], [categories.data]);
  const activeLoans = (loans.data ?? []).filter(l => l.isActive && l.outstandingBalance > 0);

  const askContext = useMemo<AskContext>(() => ({
    now: new Date(),
    txs,
    categories: cats,
    historyFrom: history.data ? new Date(history.data.from) : null,
    budgets: (dashboard.data?.budgets?.data ?? []).map(b => ({
      name: b.category.name, icon: b.category.icon, amount: b.amount, spent: b.spent, percentUsed: b.percentUsed,
    })),
    netWorth: dashboard.data?.networth?.netWorth ?? null,
    survivalMonths: safety.survivalMonths,
    emergencyFund: safety.fund,
    essentialMonthly: safety.essentialMonthly,
    loans: loans.data ?? [],
  }), [txs, cats, history.data, dashboard.data, safety.survivalMonths, safety.fund, safety.essentialMonthly, loans.data]);

  return {
    txs,
    categories: cats,
    truncated: history.data?.truncated ?? false,
    loans: activeLoans,
    goals: goals.data ?? [],
    safety,
    askContext,
    loading: history.isLoading || categories.isLoading,
    error: history.isError,
    refreshing: history.isFetching || dashboard.isFetching || loans.isFetching,
    refetch: () => { history.refetch(); categories.refetch(); dashboard.refetch(); loans.refetch(); goals.refetch(); safety.refetch(); },
  };
}

export type BrainData = ReturnType<typeof useBrainData>;

// The Investment Coach money profile (age, risk comfort, tax regime…), per browser.
export function useMoneyProfile() {
  const { value, set, loading } = useLocalPref<MoneyProfile>('velora-money-profile', DEFAULT_PROFILE, {
    parse: raw => ({ ...DEFAULT_PROFILE, ...(JSON.parse(raw) as Partial<MoneyProfile>) }),
  });
  return { profile: value, update: (patch: Partial<MoneyProfile>) => set({ ...value, ...patch }), loading, isSetUp: value.age != null };
}
