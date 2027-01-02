'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import {
  Modal, ConfirmDialog, type ConfirmData, SlowSaveHint,
  formatINR, inputCls, labelCls, primaryBtn, ghostBtn, cardCls, amountInputProps, LoadError, todayISO,
} from '@/components/ui';

// ─── Types ─────────────────────────────────────────────────────────────────────

export interface Goal {
  id: string;
  name: string;
  icon: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string | null;
  note: string | null;
  remaining: number;
  percent: number;
  reached: boolean;
}

const ICON_CHOICES = ['🎯', '🏖️', '🚗', '🏠', '💍', '🎓', '🚑', '📱', '✈️', '🎁'];

function monthYear(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

// ─── Add / edit goal ───────────────────────────────────────────────────────────

export function GoalModal({ editing, onClose, onSuccess }: {
  editing: Goal | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { getToken } = useAuth();
  const toast = useToast();
  const isEdit = !!editing;
  const [icon, setIcon] = useState(editing?.icon ?? '🎯');
  const [name, setName] = useState(editing?.name ?? '');
  const [targetAmount, setTargetAmount] = useState(editing ? String(editing.targetAmount) : '');
  const [savedAmount, setSavedAmount] = useState(editing ? String(editing.savedAmount) : '');
  const [targetDate, setTargetDate] = useState(editing?.targetDate ? todayISO(new Date(editing.targetDate)) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const snapshot = JSON.stringify([icon, name, targetAmount, savedAmount, targetDate, note]);
  const [initial] = useState(snapshot);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !targetAmount) {
      setError('Goal name and target amount are required.');
      return;
    }
    const target = parseFloat(targetAmount);
    if (isNaN(target) || target <= 0) {
      setError('Enter a target amount greater than zero.');
      return;
    }
    const saved = savedAmount ? parseFloat(savedAmount) : 0;
    if (isNaN(saved) || saved < 0) {
      setError('Saved so far can’t be negative.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const body = {
        name: name.trim(),
        icon: icon || '🎯',
        targetAmount: target,
        savedAmount: savedAmount ? saved : (isEdit ? undefined : 0),
        targetDate: targetDate || (isEdit ? null : undefined), // null clears it
        note: note.trim() || (isEdit ? null : undefined),
      };
      if (isEdit && editing) {
        await apiFetch(`/goals/${editing.id}`, token!, { method: 'PATCH', body: JSON.stringify(body) });
      } else {
        await apiFetch('/goals', token!, { method: 'POST', body: JSON.stringify(body) });
      }
      toast.show(isEdit ? 'Goal updated' : `Goal "${name.trim()}" added`, { type: 'success' });
      onSuccess();
      onClose();
    } catch (err) {
      setError((err as Error)?.message ?? (isEdit ? 'Failed to save goal.' : 'Failed to add goal.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Goal' : 'New Goal'} onClose={onClose} dirty={!loading && snapshot !== initial}>
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <span className={labelCls}>Icon</span>
          <div className="flex flex-wrap gap-2">
            {ICON_CHOICES.map(em => (
              <button
                key={em}
                type="button"
                aria-label={`Icon ${em}`}
                aria-pressed={icon === em}
                onClick={() => setIcon(em)}
                className={`w-10 h-10 rounded-full border text-lg transition-colors ${
                  icon === em
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15'
                    : 'border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="goal-name" className={labelCls}>Goal Name</label>
          <input id="goal-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Emergency fund, Goa trip" maxLength={200} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="goal-target" className={labelCls}>Target (₹)</label>
            <input id="goal-target" type="number" min="0" step="0.01" {...amountInputProps} value={targetAmount} onChange={e => setTargetAmount(e.target.value)} placeholder="50000" className={inputCls} />
          </div>
          <div>
            <label htmlFor="goal-saved" className={labelCls}>Saved so far (₹)</label>
            <input id="goal-saved" type="number" min="0" step="0.01" {...amountInputProps} value={savedAmount} onChange={e => setSavedAmount(e.target.value)} placeholder="0" className={inputCls} />
          </div>
        </div>
        <div>
          <label htmlFor="goal-date" className={labelCls}>Target Date <span className="text-gray-300 dark:text-gray-500">(optional)</span></label>
          <input id="goal-date" type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="goal-note" className={labelCls}>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></label>
          <input id="goal-note" value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="e.g. 6 months of expenses" className={inputCls} />
        </div>
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>
            {loading ? 'Saving…' : isEdit ? 'Save Goal' : 'Add Goal'}
          </button>
        </div>
        {loading && <SlowSaveHint />}
      </form>
    </Modal>
  );
}

// ─── Add / withdraw money ──────────────────────────────────────────────────────

export function ContributeGoalModal({ goal, onClose, onSuccess }: {
  goal: Goal;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { getToken } = useAuth();
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(sign: 1 | -1) {
    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const updated = await apiFetch<Goal>(`/goals/${goal.id}/contribute`, token!, {
        method: 'POST',
        body: JSON.stringify({ amount: sign * value }),
      });
      toast.show(
        updated?.reached && !goal.reached
          ? `🎉 "${goal.name}" reached!`
          : sign > 0 ? `Added ${formatINR(value)} to "${goal.name}"` : `Withdrew ${formatINR(value)} from "${goal.name}"`,
        { type: 'success' },
      );
      onSuccess();
      onClose();
    } catch (err) {
      setError((err as Error)?.message ?? 'Failed to update goal.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      title={`Add to “${goal.name}”`}
      subtitle={`${formatINR(goal.savedAmount)} of ${formatINR(goal.targetAmount)} saved`}
      onClose={onClose}
      dirty={!loading && !!amount}
    >
      <form onSubmit={e => { e.preventDefault(); submit(1); }} className="space-y-4" noValidate>
        <div>
          <label htmlFor="goal-amount" className={labelCls}>Amount (₹)</label>
          <input id="goal-amount" type="number" min="0" step="0.01" {...amountInputProps} autoFocus value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" className={inputCls} />
        </div>
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button type="button" disabled={loading} onClick={() => submit(-1)} className={`flex-1 ${ghostBtn}`}>Withdraw</button>
          <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>{loading ? 'Saving…' : 'Add money'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Goals section (list + modals) ─────────────────────────────────────────────

export default function GoalsSection({ autoOpenAdd = false, onChanged }: {
  autoOpenAdd?: boolean;
  onChanged: () => void;
}) {
  const { getToken } = useAuth();
  const toast = useToast();
  // `null` editing + open → add; a goal → edit.
  const [goalModal, setGoalModal] = useState<{ editing: Goal | null } | null>(autoOpenAdd ? { editing: null } : null);
  const [contributing, setContributing] = useState<Goal | null>(null);
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  const { data: goals = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['goals'],
    queryFn: async () => apiFetch<Goal[]>('/goals', (await getToken())!),
  });

  function askDelete(g: Goal) {
    setConfirm({
      title: 'Delete Goal',
      icon: '🗑️',
      message: `Delete "${g.name}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await apiFetch(`/goals/${g.id}`, (await getToken())!, { method: 'DELETE' });
          toast.show(`Deleted "${g.name}"`, { type: 'success' });
          onChanged();
        } catch {
          toast.show('Failed to delete goal.', { type: 'error' });
        }
      },
    });
  }

  return (
    <section id="goals" className="scroll-mt-24">
      {goalModal && (
        <GoalModal editing={goalModal.editing} onClose={() => setGoalModal(null)} onSuccess={onChanged} />
      )}
      {contributing && (
        <ContributeGoalModal goal={contributing} onClose={() => setContributing(null)} onSuccess={onChanged} />
      )}
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Goals</h2>
        <button
          onClick={() => setGoalModal({ editing: null })}
          className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90 shadow-sm"
        >
          + Add Goal
        </button>
      </div>

      {isError && goals.length === 0 ? (
        <LoadError what="your goals" onRetry={() => refetch()} />
      ) : isLoading ? (
        <div role="status" aria-label="Loading goals" className="space-y-3">
          {[1, 2].map(i => <div key={i} className="h-24 bg-gray-100 dark:bg-gray-700 rounded-2xl animate-pulse" />)}
        </div>
      ) : goals.length === 0 ? (
        <div className={`${cardCls} p-8 text-center`}>
          <p className="text-sm text-gray-500 dark:text-gray-400">No goals yet.</p>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Set a target like an emergency fund or a trip.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {goals.map(g => {
            const pct = Math.max(0, Math.min(100, g.percent || 0));
            return (
              <div key={g.id} data-testid={`goal-${g.id}`} className={`${cardCls} p-5 space-y-3`}>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-500/15 flex items-center justify-center text-lg flex-shrink-0">
                    {g.icon || '🎯'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white truncate">{g.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {g.reached ? '🎉 Reached!' : `${formatINR(g.remaining)} to go`}
                      {g.targetDate ? ` · by ${monthYear(g.targetDate)}` : ''}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="font-semibold text-gray-900 dark:text-white">{formatINR(g.savedAmount)}</p>
                    <p className="text-xs text-gray-400">of {formatINR(g.targetAmount)}</p>
                  </div>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${g.name} progress`}
                  aria-valuenow={Math.round(pct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden"
                >
                  <div className={`h-full rounded-full ${g.reached ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${pct}%` }} />
                </div>
                {g.note && <p className="text-xs text-gray-400 dark:text-gray-500">{g.note}</p>}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-500 dark:text-gray-400">{pct.toFixed(0)}% saved</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setContributing(g)}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 px-2.5 py-1 rounded-full border border-indigo-200 dark:border-indigo-500/40 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                    >
                      + Add money
                    </button>
                    <button
                      onClick={() => setGoalModal({ editing: g })}
                      aria-label={`Edit ${g.name}`}
                      className="text-xs text-violet-500 hover:text-violet-700 px-2 py-1 rounded-lg hover:bg-violet-50 dark:hover:bg-violet-900/30"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => askDelete(g)}
                      aria-label={`Delete ${g.name}`}
                      className="text-gray-400 dark:text-gray-500 hover:text-rose-400 px-1 text-lg"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
