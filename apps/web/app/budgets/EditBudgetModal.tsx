'use client';

import { useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { amountInputProps, formatINR, ghostBtn, inputCls, labelCls, Modal, primaryBtn, SlowSaveHint } from '@/components/ui';
import type { BudgetWithProgress } from './BudgetManager';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Edit an existing budget's limit. PUT /budgets is an upsert keyed on
// category + month + year, so the category and month stay locked and only the
// amount changes (same as the phone's edit sheet).
export default function EditBudgetModal({ budget, onClose, onSaved, onDelete }: {
  budget: BudgetWithProgress;
  onClose: () => void;
  onSaved: () => void;
  onDelete: () => void;
}) {
  const { getToken } = useAuth();
  const [amount, setAmount] = useState(String(budget.amount));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 1) { setError('Enter a limit of at least ₹1.'); return; }
    setSaving(true);
    setError('');
    try {
      const token = await getToken();
      await apiFetch('/budgets', token!, {
        method: 'PUT',
        body: JSON.stringify({ categoryId: budget.category.id, amount: value, month: budget.month, year: budget.year }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t save the budget.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Edit Budget" subtitle={`${formatINR(budget.spent)} spent so far`} onClose={onClose} dirty={amount !== String(budget.amount) && !saving}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <span className={labelCls}>Category</span>
          <p className="rounded-xl border border-gray-200 dark:border-gray-600 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-700/50">
            {budget.category.icon} {budget.category.name}
          </p>
          <p className="text-[11px] text-gray-400 mt-1">Category can’t be changed when editing.</p>
        </div>
        <div>
          <span className={labelCls}>Month</span>
          <p className="rounded-xl border border-gray-200 dark:border-gray-600 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-700/50">
            📅 {MONTHS[budget.month - 1]} {budget.year}
          </p>
          <p className="text-[11px] text-gray-400 mt-1">Month can’t be changed when editing.</p>
        </div>
        <div>
          <label htmlFor="edit-budget-amount" className={labelCls}>Monthly limit (₹)</label>
          <input
            id="edit-budget-amount"
            {...amountInputProps}
            type="number"
            min="1"
            step="1"
            value={amount}
            onChange={e => setAmount(e.target.value)}
            className={inputCls}
          />
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onDelete} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-rose-500 border border-rose-200 dark:border-rose-500/30">
            Delete
          </button>
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Saving…' : 'Update Budget'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
