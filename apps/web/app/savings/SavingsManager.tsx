'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import TransactionPicker, { type PickerTx } from '@/components/TransactionPicker';
import TransactionLinkField from './TransactionLinkField';
import SavingModal from './SavingModal';
import GoalsSection from './GoalsSection';
import { typeLabel, type Platform, type Saving } from './savingsTypes';
import { useUndoDelete } from '@/lib/useUndoDelete';
import {
  amountInputProps, ConfirmDialog, type ConfirmData, Field, ghostBtn, inputCls, LoadError, Modal, primaryBtn, SlowSaveHint,
} from '@/components/ui';

// ─── Types ─────────────────────────────────────────────────────────────────────

interface SavingsSummary {
  totalInvested: number;
  totalCharges: number;
  totalNetCost: number;
  totalCurrentValue: number;
  totalGainLoss: number;
  totalGainPercent: number;
  count: number;
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0,
  }).format(n);
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── Add Platform Modal ─────────────────────────────────────────────────────────

function AddPlatformModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (name: string, linked: boolean) => void }) {
  const { getToken } = useAuth();
  const [name, setName] = useState('');
  const [totalAdded, setTotalAdded] = useState('');
  const [note, setNote] = useState('');
  const [linkedTx, setLinkedTx] = useState<PickerTx | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const dirty = !loading && (!!name.trim() || !!totalAdded || !!note.trim() || !!linkedTx);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !totalAdded) { setError('Platform name and amount are required.'); return; }
    const amount = parseFloat(totalAdded);
    if (isNaN(amount) || amount <= 0) {
      setError('Enter a valid positive amount.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      await apiFetch('/savings/platforms', token!, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          totalAdded: amount,
          note: note.trim() || undefined,
          transactionId: linkedTx?.id, // the bank→wallet transfer → INVESTMENT
        }),
      });
      onSuccess(name.trim(), !!linkedTx);
      onClose();
    } catch (err) {
      setError((err as Error)?.message || 'Failed to add platform.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      title="Add Investment Platform"
      subtitle="A platform is your in-app wallet (e.g. Groww, Zerodha). Add the total amount you transferred into it."
      onClose={onClose}
      dirty={dirty}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Platform Name">
          <input
            type="text"
            placeholder="e.g. Groww, Zerodha, Post Office"
            value={name}
            onChange={e => setName(e.target.value)}
            required
            maxLength={100}
            className={inputCls}
          />
        </Field>
        <Field label="Total Transferred In (₹)">
          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder="e.g. 5000"
            value={totalAdded}
            onChange={e => setTotalAdded(e.target.value)}
            required
            {...amountInputProps}
            className={inputCls}
          />
        </Field>
        <Field label={<>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></>}>
          <input
            type="text"
            placeholder="e.g. Primary brokerage account"
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={300}
            className={inputCls}
          />
        </Field>
        <TransactionLinkField
          label="Link bank transfer (optional)"
          value={linkedTx}
          onChange={setLinkedTx}
          suggestAmount={parseFloat(totalAdded) || undefined}
          pickerTitle="Link the bank transfer"
          pickerSubtitle="Money you moved from your bank into this wallet"
          helpText="Pick the bank debit that funded this — it'll count as an investment, not an expense."
        />
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>
            {loading ? 'Adding…' : 'Add Platform'}
          </button>
        </div>
        {loading && <SlowSaveHint />}
      </form>
    </Modal>
  );
}

// ─── Top Up Platform Modal ──────────────────────────────────────────────────────

function TopUpPlatformModal({ platform, onClose, onSuccess }: { platform: Platform; onClose: () => void; onSuccess: (added: number) => void }) {
  const { getToken } = useAuth();
  const [addAmount, setAddAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const add = parseFloat(addAmount);
    if (!addAmount || isNaN(add) || add <= 0) { setError('Enter a valid positive amount.'); return; }
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const newTotal = platform.totalAdded + add;
      await apiFetch(`/savings/platforms/${platform.id}`, token!, {
        method: 'PATCH',
        body: JSON.stringify({ totalAdded: newTotal }),
      });
      onSuccess(add);
      onClose();
    } catch (err) {
      setError((err as Error)?.message || 'Failed to top up.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal title={`Top Up ${platform.name}`} onClose={onClose} dirty={!loading && !!addAmount}>
      <p className="text-sm text-gray-500 dark:text-gray-400">Current balance: <span className="font-semibold text-gray-900 dark:text-white">{formatINR(platform.balance)}</span></p>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Add Amount (₹)">
          <input
            type="number"
            min="1"
            step="0.01"
            placeholder="e.g. 2000"
            value={addAmount}
            onChange={e => setAddAmount(e.target.value)}
            required
            {...amountInputProps}
            className={inputCls}
          />
        </Field>
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>
            {loading ? 'Adding…' : 'Add Funds'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────────────

// `autoOpenAddGoal` (from /savings?add=goal, e.g. the Coach's "Add a goal")
// opens the add-goal modal straight away.
export default function SavingsManager({ autoOpenAddGoal = false }: { autoOpenAddGoal?: boolean } = {}) {
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [showAddPlatform, setShowAddPlatform] = useState(false);
  const [topUpPlatform, setTopUpPlatform] = useState<Platform | null>(null);
  const [showAddSaving, setShowAddSaving] = useState(false);
  const [editSaving, setEditSaving] = useState<Saving | null>(null);
  const [confirmData, setConfirmData] = useState<ConfirmData | null>(null);
  const [sipPickerSaving, setSipPickerSaving] = useState<Saving | null>(null);
  const [contributingId, setContributingId] = useState<string | null>(null);

  // `linkedTx`: a bank transaction was reclassified to INVESTMENT, so the
  // transaction list (and its totals) changed too.
  const invalidate = (linkedTx = false) => {
    queryClient.invalidateQueries({ queryKey: ['savings-summary'] });
    queryClient.invalidateQueries({ queryKey: ['savings-platforms'] });
    queryClient.invalidateQueries({ queryKey: ['savings-list'] });
    queryClient.invalidateQueries({ queryKey: ['goals'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }); // investments feed dashboard savings + net worth
    if (linkedTx) queryClient.invalidateQueries({ queryKey: ['transactions'] });
  };

  // POST one month's SIP, optionally linking its bank debit (reclassified to
  // INVESTMENT server-side), and say which happened.
  async function doContribute(s: Saving, transactionId: string | null) {
    setContributingId(s.id);
    try {
      const token = await getToken();
      const res = await apiFetch<{ linkResult?: { transactionId: string | null; reclassified: boolean } }>(
        `/savings/${s.id}/contribute`, token!,
        { method: 'POST', body: JSON.stringify(transactionId ? { transactionId } : {}) },
      );
      const linked = !!res?.linkResult?.reclassified;
      invalidate(linked);
      toast.show(
        linked
          ? `Linked ✅ Added ${formatINR(s.sipAmount ?? 0)} to "${s.name}" and matched your bank debit — counted as an investment, not an expense.`
          : `Added ✅ ${formatINR(s.sipAmount ?? 0)} to "${s.name}".`,
        { type: 'success', durationMs: 5000 },
      );
    } catch (err) {
      toast.show(`Could not add contribution: ${(err as Error)?.message ?? 'please try again.'}`, { type: 'error' });
    } finally {
      setContributingId(null);
    }
  }

  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: ['savings-summary'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<SavingsSummary>('/savings/summary', token!);
    },
  });

  const platformsQ = useQuery({
    queryKey: ['savings-platforms'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<Platform[]>('/savings/platforms', token!);
    },
  });
  const platforms = platformsQ.data ?? [];

  const savingsQ = useQuery({
    queryKey: ['savings-list'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<Saving[]>('/savings', token!);
    },
  });
  const savingsLoading = savingsQ.isLoading;

  // Deleting an investment: hidden at once, sent when the Undo window closes.
  const undo = useUndoDelete<Saving>({
    commit: async s => apiFetch(`/savings/${s.id}`, (await getToken())!, { method: 'DELETE' }),
    label: s => s.name,
    onDone: () => { invalidate(); return queryClient.invalidateQueries({ queryKey: ['savings-list'] }); },
  });
  const savings = (savingsQ.data ?? []).filter(s => !undo.isHidden(s.id));

  function deleteSaving(s: Saving) {
    undo.remove(s);
  }

  // A platform takes all its investments with it, so it asks first.
  function deletePlatform(p: Platform) {
    setConfirmData({
      title: 'Delete platform', icon: '🗑️', confirmLabel: 'Delete', destructive: true,
      message: `Delete "${p.name}" and all its investments? This cannot be undone.`,
      onConfirm: async () => {
        try {
          const token = await getToken();
          await apiFetch(`/savings/platforms/${p.id}`, token!, { method: 'DELETE' });
          invalidate();
          toast.show(`Deleted “${p.name}”`, { type: 'success' });
        } catch (err) {
          toast.show(`Couldn’t delete “${p.name}”${(err as Error)?.message ? `: ${(err as Error).message}` : ''}`, { type: 'error' });
        }
      },
    });
  }

  const isGain = (summary?.totalGainLoss ?? 0) >= 0;

  return (
    <>
      {/* Modals */}
      {showAddPlatform && (
        <AddPlatformModal
          onClose={() => setShowAddPlatform(false)}
          onSuccess={(name, linked) => { invalidate(linked); toast.show(`Added “${name}”`, { type: 'success' }); }}
        />
      )}
      {topUpPlatform && (
        <TopUpPlatformModal
          platform={topUpPlatform}
          onClose={() => setTopUpPlatform(null)}
          onSuccess={added => { invalidate(); toast.show(`Added ${formatINR(added)} to ${topUpPlatform.name}`, { type: 'success' }); }}
        />
      )}
      {showAddSaving && (
        <SavingModal platforms={platforms} onClose={() => setShowAddSaving(false)} onSuccess={linked => invalidate(linked)} />
      )}
      {editSaving && (
        <SavingModal platforms={platforms} editing={editSaving} onClose={() => setEditSaving(null)} onSuccess={() => invalidate()} />
      )}
      {sipPickerSaving && (
        <TransactionPicker
          type="DEBIT"
          suggestAmount={sipPickerSaving.sipAmount ?? undefined}
          title="Add contribution — link a transaction"
          subtitle={`${formatINR(sipPickerSaving.sipAmount ?? 0)} · ${sipPickerSaving.name}`}
          onClose={() => setSipPickerSaving(null)}
          onPick={tx => {
            const saving = sipPickerSaving;
            setSipPickerSaving(null);
            void doContribute(saving, tx?.id ?? null);
          }}
        />
      )}
      {confirmData && <ConfirmDialog data={confirmData} onClose={() => setConfirmData(null)} />}

      <div className="space-y-8">

        {/* ── Portfolio Summary ─────────────────────────────────────────── */}
        {summaryLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[1,2,3,4].map(i => <div key={i} className="h-24 bg-gray-100 dark:bg-gray-700 rounded-2xl animate-pulse" />)}
          </div>
        ) : summary && summary.count > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-gradient-to-br from-violet-500 to-indigo-600 rounded-2xl p-5 text-white">
              <p className="text-xs text-white/70 mb-1">Total Invested</p>
              <p className="text-xl font-bold">{formatINR(summary.totalNetCost)}</p>
              {summary.totalCharges > 0 && (
                <p className="text-xs text-white/60 mt-1">incl. {formatINR(summary.totalCharges)} charges</p>
              )}
            </div>
            <div className="bg-gradient-to-br from-indigo-500 to-blue-600 rounded-2xl p-5 text-white">
              <p className="text-xs text-white/70 mb-1">Current Value</p>
              <p className="text-xl font-bold">{formatINR(summary.totalCurrentValue)}</p>
              <p className="text-xs text-white/60 mt-1">{summary.count} investments</p>
            </div>
            <div className={`rounded-2xl p-5 text-white ${isGain ? 'bg-gradient-to-br from-emerald-500 to-teal-600' : 'bg-gradient-to-br from-rose-500 to-pink-600'}`}>
              <p className="text-xs text-white/70 mb-1">Total Gain / Loss</p>
              <p className="text-xl font-bold">{isGain ? '+' : ''}{formatINR(summary.totalGainLoss)}</p>
              <p className="text-xs text-white/60 mt-1">{summary.totalGainPercent >= 0 ? '+' : ''}{summary.totalGainPercent.toFixed(2)}%</p>
            </div>
            <div className="bg-gradient-to-br from-amber-400 to-orange-500 rounded-2xl p-5 text-white">
              <p className="text-xs text-white/70 mb-1">Total Charges</p>
              <p className="text-xl font-bold">{formatINR(summary.totalCharges)}</p>
              <p className="text-xs text-white/60 mt-1">STT, GST, brokerage</p>
            </div>
          </div>
        ) : null}

        {/* ── Platforms ─────────────────────────────────────────────────── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Investment Platforms</h2>
            <button
              onClick={() => setShowAddPlatform(true)}
              className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90 shadow-sm"
            >
              + Add Platform
            </button>
          </div>

          {platformsQ.isError && !platformsQ.data ? (
            <LoadError what="your platforms" onRetry={() => platformsQ.refetch()} />
          ) : platformsQ.isLoading ? (
            <div role="status" aria-label="Loading platforms" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map(i => <div key={i} className="h-32 bg-gray-100 dark:bg-gray-700 rounded-2xl animate-pulse" />)}
            </div>
          ) : platforms.length === 0 ? (
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8 text-center text-sm text-gray-400 dark:text-gray-500">
              No platforms yet. Add one to start tracking your in-app wallet balance.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {platforms.map(p => (
                <div key={p.id} className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-5 space-y-3 group">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-semibold text-gray-900 dark:text-white">{p.name}</p>
                      {p.note && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{p.note}</p>}
                    </div>
                    {/* Always shown on touch screens; on desktop on hover or keyboard focus. */}
                    <div className="flex gap-1 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        onClick={() => setTopUpPlatform(p)}
                        aria-label={`Top up ${p.name}`}
                        className="text-xs text-violet-500 hover:text-violet-700 px-2 py-1 rounded-lg hover:bg-violet-50 dark:hover:bg-violet-900/30"
                        title="Add more funds"
                      >
                        + Top Up
                      </button>
                      <button
                        onClick={() => deletePlatform(p)}
                        aria-label={`Delete ${p.name}`}
                        className="text-gray-400 dark:text-gray-500 hover:text-rose-400 px-2 py-1 text-lg"
                        title="Delete platform"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1.5 text-sm">
                    <div className="flex justify-between text-gray-500 dark:text-gray-400">
                      <span>Total transferred</span>
                      <span className="font-medium text-gray-900 dark:text-white">{formatINR(p.totalAdded)}</span>
                    </div>
                    <div className="flex justify-between text-gray-500 dark:text-gray-400">
                      <span>Invested</span>
                      <span className="font-medium text-gray-900 dark:text-white">{formatINR(p.totalInvested)}</span>
                    </div>
                    <div className="flex justify-between text-gray-700 dark:text-gray-300 border-t border-gray-100 dark:border-gray-700 pt-1.5">
                      <span className="font-medium">Available balance</span>
                      <span className={`font-bold ${p.balance < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {formatINR(p.balance)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Individual Savings ────────────────────────────────────────── */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Investments</h2>
            <button
              onClick={() => setShowAddSaving(true)}
              className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90 shadow-sm"
            >
              + Add Investment
            </button>
          </div>

          {savingsQ.isError && !savingsQ.data ? (
            <LoadError what="your investments" onRetry={() => savingsQ.refetch()} />
          ) : savingsLoading ? (
            <div role="status" aria-label="Loading investments" className="space-y-3">
              {[1,2,3].map(i => <div key={i} className="h-20 bg-gray-100 dark:bg-gray-700 rounded-2xl animate-pulse" />)}
            </div>
          ) : savings.length === 0 ? (
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-8 text-center text-sm text-gray-400 dark:text-gray-500">
              No investments yet. Click &ldquo;+ Add Investment&rdquo; to start tracking.
            </div>
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {savings.map(s => {
                  const t = typeLabel(s.type);
                  const gain = s.gainLoss >= 0;
                  return (
                    <div key={s.id} className="flex items-center px-5 py-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors group">
                      {/* Type icon */}
                      <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-500/15 flex items-center justify-center text-lg flex-shrink-0">
                        {t.icon}
                      </div>

                      {/* Name + meta */}
                      <div className="flex-1 min-w-0 mx-4">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-gray-900 dark:text-white truncate">{s.name}</p>
                          <span className="text-xs bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 rounded-full px-2 py-0.5 flex-shrink-0">
                            {t.label}
                          </span>
                          {s.platform && (
                            <span className="text-xs bg-violet-50 dark:bg-violet-900/40 text-violet-500 dark:text-violet-400 border border-violet-100 dark:border-violet-800 rounded-full px-2 py-0.5 flex-shrink-0">
                              {s.platform.name}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                          Invested {formatINR(s.investedAmount)}
                          {s.charges > 0 && ` + ${formatINR(s.charges)} charges`}
                          {' · '}Started {formatDate(s.startDate)}
                          {s.maturityDate && ` · Matures ${formatDate(s.maturityDate)}`}
                        </p>
                      </div>

                      {/* Values */}
                      <div className="text-right flex-shrink-0 mr-4">
                        <p className="font-semibold text-gray-900 dark:text-white">{formatINR(s.currentValue)}</p>
                        <p className={`text-xs font-medium ${gain ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {gain ? '+' : ''}{formatINR(s.gainLoss)} ({s.gainPercent >= 0 ? '+' : ''}{s.gainPercent.toFixed(1)}%)
                        </p>
                      </div>

                      {/* Monthly SIP: one tap adds a month's contribution */}
                      {s.sipAmount ? (
                        <button
                          onClick={() => setSipPickerSaving(s)}
                          disabled={contributingId === s.id}
                          className="mr-2 flex-shrink-0 text-xs font-semibold text-indigo-600 dark:text-indigo-300 px-2.5 py-1 rounded-full border border-indigo-200 dark:border-indigo-500/40 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 disabled:opacity-50"
                          title="Add this month's contribution"
                        >
                          {contributingId === s.id ? '…' : `+ ${formatINR(s.sipAmount)}/mo`}
                        </button>
                      ) : null}

                      {/* Actions */}
                      <div className="flex gap-1 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          onClick={() => setEditSaving(s)}
                          aria-label={`Edit ${s.name}`}
                          className="text-xs text-violet-500 hover:text-violet-700 px-2 py-1 rounded-lg hover:bg-violet-50 dark:hover:bg-violet-900/30"
                          title="Edit investment"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => deleteSaving(s)}
                          aria-label={`Delete ${s.name}`}
                          className="text-gray-400 dark:text-gray-500 hover:text-rose-400 text-lg px-1"
                          title="Delete (you can Undo)"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Goals ─────────────────────────────────────────────────────── */}
        <GoalsSection autoOpenAdd={autoOpenAddGoal} onChanged={() => invalidate()} />
      </div>
    </>
  );
}
