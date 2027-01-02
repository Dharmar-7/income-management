'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { formatINR } from '@/components/ui';
import { bankHex } from '@/app/import/BankChips';
import { CLEANUP_KEY } from '@income/core/cleanup';
import TransactionEditForm, { useTransaction, type TxType } from '../TransactionEditForm';
import { scheduleDelete, cancelDelete, listHref } from '../pendingDelete';

const UNDO_MS = 6000; // same Undo window as a delete on the list

interface Bank { id: string; name: string; color: string }

const TYPE_LABEL: Partial<Record<TxType, string>> = {
  DEBIT: 'Expense',
  CREDIT: 'Income',
  REFUND: 'Refund',
  INVESTMENT: 'Investment',
};
const TYPE_SIGN: Partial<Record<TxType, string>> = {
  DEBIT: '-',
  CREDIT: '+',
  REFUND: '↩',
  INVESTMENT: '→',
};
// Money-in (CREDIT/REFUND) reads green; investment transfers indigo; spend rose.
const TYPE_COLOR: Partial<Record<TxType, string>> = {
  DEBIT: 'text-rose-600',
  CREDIT: 'text-emerald-600',
  REFUND: 'text-emerald-600',
  INVESTMENT: 'text-indigo-600',
};

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default function TransactionDetail({ id }: { id: string }) {
  const { getToken } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const toast = useToast();
  // "← Transactions" goes back to the list with the filters it last had.
  const [backHref, setBackHref] = useState('/transactions');
  useEffect(() => { setBackHref(listHref()); }, []);

  // Same cache entry as the edit form, so both show the saved values.
  const { data: tx, isLoading, error } = useTransaction(id);

  const { data: banks } = useQuery<Bank[]>({
    queryKey: ['banks'],
    queryFn: async () => apiFetch('/banks', (await getToken())!),
    staleTime: 60 * 1000,
  });
  const bank = tx?.bankId ? (banks ?? []).find(b => b.id === tx.bankId) : undefined;

  function refreshAfterDelete() {
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['tx-history'] });
    queryClient.invalidateQueries({ queryKey: ['banks'] });
    queryClient.invalidateQueries({ queryKey: CLEANUP_KEY });
  }

  // Like the list: back to Transactions at once with an Undo toast; the server
  // delete is only sent once the Undo window has passed.
  function deleteWithUndo() {
    if (!tx) return;
    const name = tx.merchant;
    scheduleDelete(id, async () => {
      try {
        await apiFetch(`/transactions/${id}`, (await getToken())!, { method: 'DELETE' });
        queryClient.removeQueries({ queryKey: ['transaction', id] });
      } catch {
        toast.show(`Couldn’t delete “${name}”.`, { type: 'error' });
      } finally {
        refreshAfterDelete();
      }
    }, UNDO_MS);
    toast.show(`Deleted “${name}”${tx.source !== 'MANUAL' ? ' · re-importing the same statement may bring it back' : ''}`, {
      actionLabel: 'Undo',
      durationMs: UNDO_MS - 300,
      onAction: () => { cancelDelete(id); },
    });
    router.push(backHref);
  }

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8 animate-pulse space-y-4">
        <div className="h-6 bg-gray-100 dark:bg-gray-700 rounded w-48" />
        <div className="h-10 bg-gray-100 dark:bg-gray-700 rounded w-32" />
        <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-24" />
      </div>
    );
  }

  if (error || !tx) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8 text-center">
        <p className="text-gray-400 dark:text-gray-500 text-sm">Transaction not found.</p>
        <button
          onClick={() => router.back()}
          className="mt-4 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white underline"
        >
          Go back
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Link href={backHref} className="inline-flex items-center gap-1 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white">
        <span aria-hidden>←</span> Transactions
      </Link>
      {/* Header card */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-2xl flex-shrink-0">
            {tx.category?.icon ?? '📦'}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{tx.merchant}</h2>
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-0.5">{formatDate(tx.date)}</p>
          </div>
          <div className={`text-2xl font-bold flex-shrink-0 ${TYPE_COLOR[tx.type] ?? ''}`}>
            {TYPE_SIGN[tx.type] ?? ''}{formatINR(tx.amount)}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-gray-400 dark:text-gray-500">Type</p>
            <p className="font-medium mt-0.5 dark:text-white">
              {TYPE_LABEL[tx.type] ?? tx.type}
            </p>
          </div>
          <div>
            <p className="text-gray-400 dark:text-gray-500">Category</p>
            <p className="font-medium mt-0.5 dark:text-white">
              {tx.category ? `${tx.category.icon} ${tx.category.name}` : 'Uncategorized'}
            </p>
          </div>
          <div>
            <p className="text-gray-400 dark:text-gray-500">Source</p>
            <p className="font-medium mt-0.5 capitalize dark:text-white">{tx.source.toLowerCase().replace('_', ' ')}</p>
          </div>
          <div>
            <p className="text-gray-400 dark:text-gray-500">Bank</p>
            <p className="font-medium mt-0.5 dark:text-white flex items-center gap-1.5">
              {bank ? (
                <>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: bankHex(bank.color) }} aria-hidden />
                  {bank.name}
                </>
              ) : <span className="text-gray-400 font-normal">None</span>}
            </p>
          </div>
          <div>
            <p className="text-gray-400 dark:text-gray-500">Note</p>
            <p className="font-medium mt-0.5 text-gray-700 dark:text-gray-300">
              {tx.description ?? <span className="text-gray-400 font-normal">None</span>}
            </p>
          </div>
        </div>
      </div>

      {/* Edit card: open straight away, no extra Edit click */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-6">
        <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-4">Edit details</h3>
        <TransactionEditForm id={id} />
      </div>

      {/* Delete */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={deleteWithUndo}
          title="Delete (you can Undo)"
          className="rounded-full border border-rose-200 dark:border-rose-900 px-4 py-2 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
        >
          🗑️ Delete transaction
        </button>
      </div>
    </div>
  );
}
