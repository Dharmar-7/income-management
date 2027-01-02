'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { Chips, ConfirmDialog, Field, LoadError, amountInputProps, formatINR, inputCls, type ConfirmData } from '@/components/ui';
import EditBudgetModal from './EditBudgetModal';

interface Category {
  id: string;
  name: string;
  icon: string;
}

export interface BudgetWithProgress {
  id: string;
  amount: number;
  month: number;
  year: number;
  category: Category;
  spent: number;
  remaining: number;
  percentUsed: number;
}

interface BudgetsResponse {
  data: BudgetWithProgress[];
  month: number;
  year: number;
}


const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function BudgetManager() {
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<BudgetWithProgress | null>(null);
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());

  // Add-budget form state
  const [showForm, setShowForm] = useState(false);
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formAmount, setFormAmount] = useState('');

  // Fetch budgets with progress for the selected month
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['budgets', month, year],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<BudgetsResponse>(`/budgets?month=${month}&year=${year}`, token!);
    },
  });

  // Fetch all categories for the add-budget dropdown
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<Category[]>('/transactions/categories', token!);
    },
  });

  // Upsert budget
  const upsertMutation = useMutation({
    mutationFn: async (body: { categoryId: string; amount: number; month: number; year: number }) => {
      const token = await getToken();
      return apiFetch('/budgets', token!, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['budgets', month, year] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
      setFormCategoryId('');
      setFormAmount('');
    },
  });

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['budgets', month, year] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }

  // Delete budget — always asks first (as on the phone).
  function confirmRemove(budget: BudgetWithProgress) {
    setEditing(null);
    setConfirm({
      title: 'Delete this budget?',
      icon: '🗑️',
      confirmLabel: 'Delete',
      destructive: true,
      message: `The monthly limit for ${budget.category.name} will be removed. Your transactions stay untouched.`,
      onConfirm: async () => {
        try {
          const token = await getToken();
          await apiFetch(`/budgets/${budget.id}`, token!, { method: 'DELETE' });
          invalidate();
          toast.show(`Removed the ${budget.category.name} budget`, { type: 'success' });
        } catch {
          toast.show('Couldn’t remove the budget. Please try again.', { type: 'error' });
        }
      },
    });
  }

  // Move the month one step, rolling over the year.
  function stepMonth(delta: number) {
    const d = new Date(year, month - 1 + delta, 1);
    setMonth(d.getMonth() + 1);
    setYear(d.getFullYear());
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!formCategoryId || !formAmount) return;
    upsertMutation.mutate({
      categoryId: formCategoryId,
      amount: parseFloat(formAmount),
      month,
      year,
    });
  }

  // Categories that don't have a budget yet this month (to avoid duplicates in dropdown)
  const budgetedCategoryIds = new Set(data?.data.map(b => b.category.id) ?? []);
  const availableCategories = (categories ?? []).filter(c => !budgetedCategoryIds.has(c.id));
  const overCount = data?.data.filter(b => b.percentUsed >= 100).length ?? 0;
  const onTrackCount = data?.data.filter(b => b.percentUsed < 80).length ?? 0;

  return (
    <div className="space-y-4">
      {/* Month picker */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-4 flex flex-wrap items-center gap-3">
        {/* ‹ December 2026 › — keyboard-friendly month stepper */}
        <div className="flex items-center gap-1" role="group" aria-label="Month">
          <button
            type="button"
            onClick={() => stepMonth(-1)}
            aria-label="Previous month"
            className="w-9 h-9 rounded-full flex items-center justify-center text-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
          >
            ‹
          </button>
          <p className="min-w-[9.5rem] text-center text-sm font-semibold text-gray-900 dark:text-white" aria-live="polite" data-testid="budget-month">
            📅 {MONTHS[month - 1]} {year}
          </p>
          <button
            type="button"
            onClick={() => stepMonth(1)}
            aria-label="Next month"
            className="w-9 h-9 rounded-full flex items-center justify-center text-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
          >
            ›
          </button>
          {(month !== now.getMonth() + 1 || year !== now.getFullYear()) && (
            <button
              type="button"
              onClick={() => { setMonth(now.getMonth() + 1); setYear(now.getFullYear()); }}
              className="ml-1 rounded-full border border-gray-200 dark:border-gray-600 px-3 py-1 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              This month
            </button>
          )}
        </div>
        <span className="text-sm text-gray-400 dark:text-gray-500 ml-auto text-right">
          {data?.data.length ?? 0} budget{data?.data.length !== 1 ? 's' : ''} set
          {!!data?.data.length && (
            <span className="block text-xs">{onTrackCount} on track · {overCount} over budget</span>
          )}
        </span>
      </div>

      {/* Budget list */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
        {isLoading ? (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="px-6 py-5 animate-pulse space-y-2">
                <div className="flex justify-between">
                  <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-28" />
                  <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-20" />
                </div>
                <div className="h-2 bg-gray-100 dark:bg-gray-700 rounded-full" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <LoadError what="your budgets" onRetry={() => refetch()} className="border-0 shadow-none" />
        ) : data?.data.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-gray-400 dark:text-gray-500">
            No budgets set for {MONTHS[month - 1]} {year}. Add one below.
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {data?.data.map(budget => {
              const isOver = budget.percentUsed >= 100;
              const isWarning = budget.percentUsed >= 80 && !isOver;
              const barColor = isOver
                ? 'bg-gradient-to-r from-red-500 to-rose-500'
                : isWarning
                ? 'bg-gradient-to-r from-amber-400 to-yellow-500'
                : 'bg-gradient-to-r from-emerald-400 to-teal-500';

              return (
                <div key={budget.id} className="relative px-6 py-5 hover:bg-gray-50/60 dark:hover:bg-white/5">
                  {/* Remove sits on top of the card; clicking anywhere else edits it */}
                  <button
                    type="button"
                    onClick={() => confirmRemove(budget)}
                    aria-label={`Remove ${budget.category.name} budget`}
                    className="absolute right-6 top-5 z-10 text-xs text-gray-300 dark:text-gray-600 hover:text-red-500 transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(budget)}
                    aria-label={`Edit ${budget.category.name} budget`}
                    className="block w-full text-left cursor-pointer"
                  >
                  <div className="flex items-center gap-3 mb-3 pr-14">
                    <span className="text-lg" aria-hidden>{budget.category.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-gray-900 dark:text-white text-sm">
                          {budget.category.name}
                        </span>
                        <span className="text-sm text-gray-500 dark:text-gray-400">
                          {formatINR(budget.spent)} of {formatINR(budget.amount)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${Math.min(budget.percentUsed, 100)}%` }}
                    />
                  </div>

                  <div className="flex justify-between mt-1.5 text-xs text-gray-400 dark:text-gray-500">
                    <span>
                      {isOver
                        ? `${formatINR(Math.abs(budget.remaining))} over budget`
                        : `${formatINR(budget.remaining)} remaining`}
                    </span>
                    <span>{Math.round(budget.percentUsed)}% used</span>
                  </div>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add budget */}
      {!showForm ? (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          disabled={availableCategories.length === 0}
          className="w-full rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-700 py-4 text-sm text-gray-400 dark:text-gray-500 hover:border-gray-300 dark:hover:border-gray-600 hover:text-gray-600 dark:hover:text-gray-300 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          + Set a budget for another category
        </button>
      ) : (
        <form
          onSubmit={handleAdd}
          className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 space-y-4"
        >
          <h3 className="font-semibold text-gray-800 dark:text-gray-100 text-sm">New Budget</h3>

          <div role="group" aria-labelledby="new-budget-cat">
            <p id="new-budget-cat" className="block text-xs text-gray-400 dark:text-gray-500 mb-1.5">Category</p>
            <Chips
              value={formCategoryId}
              onChange={v => setFormCategoryId(v)}
              options={availableCategories.map(c => ({ value: c.id, label: `${c.icon} ${c.name}` }))}
            />
          </div>

          <Field label="Monthly limit (₹)" className="max-w-xs">
            <input
              {...amountInputProps}
              type="number"
              min="1"
              step="1"
              value={formAmount}
              onChange={e => setFormAmount(e.target.value)}
              placeholder="e.g. 5000"
              required
              className={inputCls}
            />
          </Field>
          {!formCategoryId && formAmount && (
            <p className="text-xs text-amber-600 dark:text-amber-400">Pick a category above.</p>
          )}

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => { setShowForm(false); setFormCategoryId(''); setFormAmount(''); }}
              className="rounded-full border border-gray-200 dark:border-gray-600 dark:text-gray-300 px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={upsertMutation.isPending}
              className="rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm text-white hover:opacity-90 disabled:opacity-50 shadow-md shadow-indigo-200"
            >
              {upsertMutation.isPending ? 'Saving...' : 'Save Budget'}
            </button>
          </div>
        </form>
      )}

      {editing && (
        <EditBudgetModal
          budget={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); invalidate(); toast.show(`Updated the ${editing.category.name} budget`, { type: 'success' }); }}
          onDelete={() => confirmRemove(editing)}
        />
      )}
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}
