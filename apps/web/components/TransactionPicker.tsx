'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { Modal, formatINR, inputCls, ghostBtn, ListSkeleton, LoadError } from '@/components/ui';

export interface PickerTx {
  id: string;
  merchant: string;
  description: string | null;
  amount: number;
  date: string;
  type: string;
}

// Search and pick one of your bank transactions to link (an EMI, a bill…).
// Same-amount transactions are pinned to the top. "Record without linking"
// calls onPick(null). Mirrors the mobile TransactionPickerSheet.
export default function TransactionPicker({ onClose, onPick, suggestAmount, type, title, subtitle }: {
  onClose: () => void;
  onPick: (tx: PickerTx | null) => void;
  suggestAmount?: number;
  type?: string;
  title?: string;
  subtitle?: string;
}) {
  const { getToken } = useAuth();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');

  useEffect(() => {
    const t = setTimeout(() => setSearch(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);

  const params = new URLSearchParams({
    page: '1', limit: '40', sortBy, sortOrder: 'desc',
    ...(search && { search }),
    ...(type && { type }),
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['tx-picker', search, sortBy, type],
    queryFn: async () => apiFetch<{ data: PickerTx[] }>(`/transactions?${params}`, (await getToken())!),
    staleTime: 60 * 1000,
  });

  const all = data?.data ?? [];
  const suggested = !search && suggestAmount ? all.filter(t => Math.abs(t.amount - suggestAmount) <= 1) : [];
  const ids = new Set(suggested.map(t => t.id));
  const rest = all.filter(t => !ids.has(t.id));

  const row = (t: PickerTx, hint = false) => (
    <button
      key={t.id}
      type="button"
      onClick={() => onPick(t)}
      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-gray-50 dark:hover:bg-gray-700 ${hint ? 'bg-indigo-50 dark:bg-indigo-500/10' : ''}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{t.merchant}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {new Date(t.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })} · {t.type}
        </p>
      </div>
      <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatINR(t.amount)}</span>
    </button>
  );

  return (
    <Modal title={title ?? 'Link a transaction'} subtitle={subtitle} onClose={onClose} wide>
      <input autoFocus type="search" aria-label="Search transactions" value={input} onChange={e => setInput(e.target.value)} placeholder="Search merchant or note…" className={inputCls} />
      <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400" role="group" aria-label="Sort by">
        Sort:
        {(['date', 'amount'] as const).map(k => (
          <button
            key={k}
            type="button"
            aria-pressed={sortBy === k}
            onClick={() => setSortBy(k)}
            className={`px-2.5 py-1 rounded-full border ${sortBy === k ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300' : 'border-gray-200 dark:border-gray-600'}`}
          >
            {k === 'date' ? 'Date' : 'Amount'}
          </button>
        ))}
      </div>
      <div className="max-h-80 overflow-y-auto -mx-1 space-y-0.5">
        {isLoading && <ListSkeleton rows={3} label="Loading transactions" />}
        {isError && !data && <LoadError what="your transactions" onRetry={() => refetch()} />}
        {!isLoading && !isError && all.length === 0 && <p className="text-sm text-gray-400 text-center py-6">No transactions found.</p>}
        {suggested.length > 0 && (
          <>
            <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 px-3 pt-1">Likely matches</p>
            {suggested.map(t => row(t, true))}
            <p className="text-xs font-semibold text-gray-400 px-3 pt-2">All transactions</p>
          </>
        )}
        {rest.map(t => row(t))}
      </div>
      <button type="button" onClick={() => onPick(null)} className={`w-full ${ghostBtn}`}>
        Skip linking (Velora matches it or records a new one)
      </button>
    </Modal>
  );
}
