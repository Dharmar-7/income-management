'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { formatINR, ghostBtn, inputCls, Modal, primaryBtn, SlowSaveHint } from '@/components/ui';

// Bank balances, web version of the mobile Home chip. IOB/TMB SMS don't carry
// the balance, so the user types each bank's balance once and the server moves
// it forward by that bank's transactions since then (banks/bank-balance.util.ts).

interface Tracked { current: number; change: number; counted: number; unknown: number }
interface BankRow { id: string; name: string; color: string; balance: number | null; balanceAt: string | null; tracked: Tracked | null }

function compactINR(n: number) {
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  const one = (x: number) => x.toFixed(1).replace(/\.0$/, '');
  if (a >= 1e7) return `${sign}₹${one(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${one(a / 1e5)}L`;
  return `${sign}${formatINR(a)}`;
}

function whenLabel(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `on ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

export default function BankBalanceChip() {
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const { data } = useQuery<BankRow[]>({
    queryKey: ['banks'],
    queryFn: async () => apiFetch('/banks', (await getToken())!),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true, // transactions change elsewhere; recompute on return
  });
  const banks = data ?? [];
  const tracked = banks.filter(b => b.tracked);
  const total = tracked.reduce((n, b) => n + b.tracked!.current, 0);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex flex-col items-end rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-gray-900 px-4 py-2 shadow-sm hover:border-indigo-300"
        aria-label={tracked.length ? `Bank balance ${formatINR(total)}` : 'Set your bank balances'}
      >
        <span className="text-[10px] font-bold tracking-wide text-gray-400">🏦 BANK</span>
        <span className={`text-lg font-extrabold ${total < 0 ? 'text-rose-500' : 'text-gray-900 dark:text-white'}`}>
          {tracked.length ? compactINR(total) : 'Set ›'}
        </span>
      </button>
      {open && <BankBalancesModal banks={banks} total={total} trackedCount={tracked.length} onClose={() => setOpen(false)} />}
    </>
  );
}

function BankBalancesModal({ banks, total, trackedCount, onClose }: { banks: BankRow[]; total: number; trackedCount: number; onClose: () => void }) {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<BankRow | null>(null);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function startEdit(b: BankRow) {
    setEditing(b);
    setValue(b.tracked ? String(Math.round(b.tracked.current * 100) / 100) : '');
    setError('');
  }

  async function save(balance: number | null) {
    if (!editing) return;
    setSaving(true);
    setError('');
    try {
      await apiFetch(`/banks/${editing.id}`, (await getToken())!, { method: 'PATCH', body: JSON.stringify({ balance }) });
      await qc.invalidateQueries({ queryKey: ['banks'] });
      toast.show(balance === null ? `Stopped tracking ${editing.name}` : `${editing.name} balance set to ${formatINR(balance)}`, { type: 'success' });
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save.');
    } finally {
      setSaving(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = parseFloat(value.replace(/,/g, ''));
    if (value.trim() === '' || isNaN(n)) { setError('Enter the balance your bank app shows.'); return; }
    save(Math.round(n * 100) / 100);
  }

  if (editing) {
    return (
      <Modal title={`${editing.name} balance`} subtitle="Type the balance your bank app or passbook shows right now." onClose={() => setEditing(null)}>
        <form onSubmit={submit} className="space-y-4">
          <input autoFocus type="text" inputMode="decimal" className={`${inputCls} text-xl font-bold`} value={value} onChange={e => setValue(e.target.value)} placeholder="e.g. 25000" />
          {error && <p className="text-xs text-rose-500">{error}</p>}
          <button type="submit" disabled={saving} className={`w-full ${primaryBtn}`}>{saving ? 'Saving…' : 'Save balance'}</button>
          {saving && <SlowSaveHint />}
          {!saving && (
            <div className="flex justify-between text-sm">
              <button type="button" onClick={() => setEditing(null)} className="text-gray-500">‹ Back</button>
              {editing.tracked && <button type="button" onClick={() => save(null)} className="text-rose-500">Stop tracking</button>}
            </div>
          )}
        </form>
      </Modal>
    );
  }

  return (
    <Modal title="Bank balances" onClose={onClose}>
      <div>
        <p className="text-3xl font-extrabold text-gray-900 dark:text-white">{trackedCount ? formatINR(total) : '—'}</p>
        <p className="text-xs text-gray-500 mt-1">
          {trackedCount ? `Total across ${trackedCount} bank${trackedCount === 1 ? '' : 's'}` : 'Set a balance for each bank to see your total here.'}
        </p>
      </div>
      <div className="divide-y divide-gray-100 dark:divide-white/10 max-h-96 overflow-y-auto">
        {banks.length === 0 && (
          <p className="text-sm text-gray-500 py-3">No banks yet. Add one from a transaction’s Bank field (for example IOB or TMB), then set its balance here.</p>
        )}
        {banks.map(b => {
          const t = b.tracked;
          return (
            <div key={b.id} className="flex items-center gap-3 py-3">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-gray-900 dark:text-white truncate">{b.name}</p>
                <p className="text-xs text-gray-500">
                  {t && b.balance != null && b.balanceAt
                    ? `Set ${formatINR(b.balance)} ${whenLabel(b.balanceAt)}` +
                      (t.counted ? ` · ${t.change >= 0 ? '+' : '−'}${formatINR(Math.abs(t.change))} from ${t.counted} since` : '') +
                      (t.unknown ? ` · ${t.unknown} transfer${t.unknown === 1 ? '' : 's'} not counted` : '')
                    : 'Not set yet'}
                </p>
              </div>
              <div className="text-right">
                {t && <p className={`font-extrabold ${t.current < 0 ? 'text-rose-500' : 'text-gray-900 dark:text-white'}`}>{formatINR(t.current)}</p>}
                <button onClick={() => startEdit(b)} className="text-xs font-bold text-indigo-600 dark:text-indigo-300">{t ? 'Update' : 'Set balance'}</button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-gray-400">
        Your bank SMS don’t include the balance, so type it once. Velora keeps it up to date from that bank’s transactions. If it drifts, tap Update.
      </p>
      <button onClick={onClose} className={`w-full ${ghostBtn}`}>Close</button>
    </Modal>
  );
}
