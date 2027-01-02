'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { Chips } from '@/components/ui';
import BankChips from '@/app/import/BankChips';
import { CLEANUP_KEY } from '@income/core/cleanup';
import { dayKey } from '@income/core/txView';

// The transaction edit form, opened straight away (no extra "Edit" click).
// Used inline under a row on the Transactions list and on the detail page.
// It loads the full transaction itself (the list rows don't carry upiId/bankId).

export interface Category { id: string; name: string; icon: string }
export type TxType = 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT' | 'TRANSFER';
export interface FullTransaction {
  id: string;
  merchant: string;
  amount: number;
  date: string;
  type: TxType;
  description: string | null;
  source: string;
  upiId?: string | null; // the other side's UPI ID (bank SMS) — names can be remembered for it
  bankId?: string | null;
  category: Category | null;
}

const TYPE_OPTIONS: { value: TxType; label: string }[] = [
  { value: 'DEBIT', label: '💸 Expense' },
  { value: 'CREDIT', label: '💰 Income' },
  { value: 'REFUND', label: '↩️ Refund' },
  { value: 'INVESTMENT', label: '📊 Investment' },
];

// The calendar day as the user sees it (local time). Slicing the UTC ISO string
// would show the day before for anything between midnight and 5:30 am IST.
export function localDay(iso: string): string {
  return dayKey(new Date(iso));
}

const inputCls =
  'w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-gray-400';

export function useTransaction(id: string) {
  const { getToken } = useAuth();
  return useQuery({
    queryKey: ['transaction', id],
    queryFn: async () => apiFetch<FullTransaction>(`/transactions/${id}`, (await getToken())!),
  });
}

export default function TransactionEditForm({
  id, onDone, onCancel, showFullPageLink = false,
}: {
  id: string;
  onDone?: () => void;
  onCancel?: () => void;
  showFullPageLink?: boolean;
}) {
  const { data: tx, isLoading, error } = useTransaction(id);

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-3" aria-label="Loading transaction">
        <div className="h-8 bg-gray-100 dark:bg-gray-700 rounded-xl w-2/3" />
        <div className="h-9 bg-gray-100 dark:bg-gray-700 rounded-xl" />
        <div className="h-9 bg-gray-100 dark:bg-gray-700 rounded-xl" />
      </div>
    );
  }
  if (error || !tx) {
    return <p className="text-sm text-rose-500">Couldn’t load this transaction. Try again.</p>;
  }
  // Keyed so the fields start from this transaction's saved values.
  return <Form key={tx.id} tx={tx} onDone={onDone} onCancel={onCancel} showFullPageLink={showFullPageLink} />;
}

function Form({
  tx, onDone, onCancel, showFullPageLink,
}: {
  tx: FullTransaction;
  onDone?: () => void;
  onCancel?: () => void;
  showFullPageLink: boolean;
}) {
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const initialDate = localDay(tx.date);
  const [txType, setTxType] = useState<TxType>(tx.type);
  const [amount, setAmount] = useState(String(tx.amount));
  const [date, setDate] = useState(initialDate);
  const [merchant, setMerchant] = useState(tx.merchant);
  const [selectedCategory, setSelectedCategory] = useState(tx.category?.id ?? '');
  const [bankId, setBankId] = useState<string | null>(tx.bankId ?? null);
  const [note, setNote] = useState(tx.description ?? '');
  const [rememberName, setRememberName] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => apiFetch<Category[]>('/transactions/categories', (await getToken())!),
  });

  const mutation = useMutation({
    mutationFn: async (body: Record<string, unknown>) =>
      apiFetch<FullTransaction & { renamedOthers?: number }>(`/transactions/${tx.id}`, (await getToken())!, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: saved => {
      if (saved?.renamedOthers !== undefined && saved.upiId) {
        const n = saved.renamedOthers;
        toast.show(
          `Velora will call ${saved.upiId} “${saved.merchant}” from now on` +
            (n ? `, and renamed ${n} earlier ${n === 1 ? 'one' : 'ones'}.` : '.'),
          { type: 'success' },
        );
      } else {
        toast.show('Saved', { type: 'success' });
      }
      // Refresh the list, this transaction, the dashboard and bank totals.
      queryClient.invalidateQueries({ queryKey: ['transaction', tx.id] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['tx-history'] });
      queryClient.invalidateQueries({ queryKey: ['banks'] });
      queryClient.invalidateQueries({ queryKey: CLEANUP_KEY });
      onDone?.();
    },
  });

  const nameChanged = merchant.trim() !== '' && merchant.trim() !== tx.merchant;

  function save() {
    const parsed = parseFloat(amount);
    if (!merchant.trim()) return setFormError('Merchant is required.');
    if (isNaN(parsed) || parsed <= 0) return setFormError('Enter a valid amount.');
    if (!date) return setFormError('Date is required.');
    setFormError(null);
    mutation.mutate({
      amount: parsed,
      merchant: merchant.trim(),
      type: txType,
      // Only send the date when it was changed, so saving a new category never
      // resets the transaction's time (or moves it to another day).
      ...(date !== initialDate ? { date } : {}),
      categoryId: selectedCategory, // '' clears it (Uncategorized)
      description: note,            // '' clears the note
      bankId: bankId ?? '',         // '' clears the bank
      ...(nameChanged && tx.upiId && rememberName ? { rememberName: true } : {}),
    });
  }

  return (
    <form
      className="space-y-4"
      aria-label={`Edit ${tx.merchant}`}
      onSubmit={e => { e.preventDefault(); save(); }}
      onKeyDown={e => { if (e.key === 'Escape' && onCancel) { e.stopPropagation(); onCancel(); } }}
    >
      <div>
        <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Type</label>
        <Chips options={TYPE_OPTIONS} value={txType} onChange={setTxType} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor={`amt-${tx.id}`} className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Amount (₹)</label>
          <input
            id={`amt-${tx.id}`}
            type="number" inputMode="decimal" min="0" step="0.01"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            placeholder="0.00"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor={`date-${tx.id}`} className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Date</label>
          <input id={`date-${tx.id}`} type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
        </div>
      </div>

      <div>
        <label htmlFor={`merchant-${tx.id}`} className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Merchant</label>
        <input
          id={`merchant-${tx.id}`}
          type="text" maxLength={200}
          value={merchant}
          onChange={e => setMerchant(e.target.value)}
          placeholder="e.g. Swiggy"
          className={inputCls}
        />
        {tx.upiId && nameChanged && (
          <label className="mt-2 flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300 cursor-pointer">
            <input type="checkbox" checked={rememberName} onChange={e => setRememberName(e.target.checked)} className="mt-0.5 accent-indigo-600" />
            <span>
              Remember this name for <span className="font-mono text-xs">{tx.upiId}</span>
              <span className="block text-xs text-gray-400 dark:text-gray-500">
                Earlier and future payments with this UPI ID get the same name (and category).
              </span>
            </span>
          </label>
        )}
      </div>

      <div>
        <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Category</label>
        <Chips
          value={selectedCategory}
          onChange={setSelectedCategory}
          options={[
            { value: '', label: '📦 Uncategorized' },
            ...(categories ?? []).map(c => ({ value: c.id, label: `${c.icon} ${c.name}` })),
          ]}
        />
      </div>

      <div>
        <label className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Bank</label>
        <BankChips value={bankId} onChange={setBankId} label="Bank" />
      </div>

      <div>
        <label htmlFor={`note-${tx.id}`} className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Note</label>
        <textarea
          id={`note-${tx.id}`}
          value={note}
          onChange={e => setNote(e.target.value)}
          rows={2}
          placeholder="Add a note..."
          className={`${inputCls} resize-none`}
        />
      </div>

      <div className="flex items-center gap-2">
        {showFullPageLink && (
          <Link href={`/transactions/${tx.id}`} className="text-xs text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 hover:underline">
            Open full page ↗
          </Link>
        )}
        <div className="flex-1" />
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border border-gray-200 dark:border-gray-600 dark:text-gray-300 px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm text-white hover:opacity-90 disabled:opacity-50 shadow-md shadow-indigo-200 dark:shadow-none"
        >
          {mutation.isPending ? 'Saving...' : 'Save'}
        </button>
      </div>

      {(formError || mutation.isError) && (
        <p className="text-sm text-red-500 text-center">{formError ?? 'Failed to save. Try again.'}</p>
      )}
    </form>
  );
}
