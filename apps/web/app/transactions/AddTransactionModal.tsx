'use client';

import { useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { todayISO } from '@/components/ui';
import BankChips from '@/app/import/BankChips';
import BankAskDialog from '@/components/BankAskDialog';

interface Category {
  id: string;
  name: string;
  icon: string;
}

type TxType = 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT';

interface Props {
  categories: Category[];
  initialType?: TxType; // e.g. /transactions?add=income opens with Income picked
  onClose: () => void;
  onSuccess: () => void;
}

export default function AddTransactionModal({ categories, initialType, onClose, onSuccess }: Props) {
  const { getToken } = useAuth();

  const [type, setType] = useState<TxType>(initialType ?? 'DEBIT');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState(() => todayISO());
  const [bankId, setBankId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [askBank, setAskBank] = useState(false); // "Which bank?" before saving with none

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount || !merchant || !date) return;
    // No bank picked → ask first (forgetting means editing it later).
    if (!bankId) { setAskBank(true); return; }
    save(bankId);
  }

  async function save(bank: string | null) {
    setLoading(true);
    setError('');

    try {
      const token = await getToken();
      await apiFetch('/transactions', token!, {
        method: 'POST',
        body: JSON.stringify({
          amount: parseFloat(amount),
          merchant: merchant.trim(),
          type,
          date,
          categoryId: categoryId || undefined,
          description: description.trim() || undefined,
          bankId: bank || undefined,
        }),
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Failed to add transaction.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    {askBank && (
      <BankAskDialog
        onPick={id => { setAskBank(false); setBankId(id); save(id); }}
        onSkip={() => { setAskBank(false); save(null); }}
        onCancel={() => setAskBank(false)}
      />
    )}
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add Transaction"
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 space-y-5"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Add Transaction</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-xl leading-none">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Type toggle */}
          <div className="flex rounded-xl overflow-hidden border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700">
            <button
              type="button"
              onClick={() => setType('DEBIT')}
              className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                type === 'DEBIT'
                  ? 'bg-rose-500 text-white'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              💸 Expense
            </button>
            <button
              type="button"
              onClick={() => setType('CREDIT')}
              className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                type === 'CREDIT'
                  ? 'bg-emerald-500 text-white'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              💰 Income
            </button>
            <button
              type="button"
              onClick={() => setType('REFUND')}
              className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                type === 'REFUND'
                  ? 'bg-teal-500 text-white'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              ↩️ Refund
            </button>
            <button
              type="button"
              onClick={() => setType('INVESTMENT')}
              className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                type === 'INVESTMENT'
                  ? 'bg-indigo-500 text-white'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              📊 Investment
            </button>
          </div>

          {/* Amount */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Amount (₹)</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              placeholder="0.00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
              className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-violet-400"
            />
          </div>

          {/* Merchant */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">
              {type === 'DEBIT' ? 'Merchant / Paid to'
                : type === 'REFUND' ? 'Refunded by'
                : type === 'INVESTMENT' ? 'Platform / App'
                : 'Received from'}
            </label>
            <input
              type="text"
              placeholder={type === 'DEBIT' ? 'e.g. Electricity Board'
                : type === 'REFUND' ? 'e.g. IRCTC'
                : type === 'INVESTMENT' ? 'e.g. Groww, Zerodha'
                : 'e.g. Salary'}
              value={merchant}
              onChange={e => setMerchant(e.target.value)}
              required
              maxLength={200}
              className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-violet-400"
            />
          </div>

          {/* Category chips */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Category</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCategoryId('')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  !categoryId
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-violet-300 hover:text-violet-600'
                }`}
              >
                📦 Uncategorized
              </button>
              {categories.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryId(c.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    categoryId === c.id
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-violet-300 hover:text-violet-600'
                  }`}
                >
                  {c.icon} {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Date */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Date</label>
            <input
              type="date"
              value={date}
              onChange={e => setDate(e.target.value)}
              required
              max={todayISO()}
              className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-violet-400"
            />
          </div>

          {/* Bank */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">
              Bank <span className="text-gray-300 dark:text-gray-600">(optional)</span>
            </label>
            <BankChips value={bankId} onChange={setBankId} disabled={loading} label="Bank" />
          </div>

          {/* Note */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">
              Note <span className="text-gray-300 dark:text-gray-600">(optional)</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Q1 electricity bill"
              value={description}
              onChange={e => setDescription(e.target.value)}
              maxLength={500}
              className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-violet-400"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-500">{error}</p>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-gray-200 dark:border-gray-600 py-2.5 text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {loading ? 'Adding…' : 'Add Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
    </>
  );
}
