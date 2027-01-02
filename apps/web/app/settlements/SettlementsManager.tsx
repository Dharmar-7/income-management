'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { useUndoDelete } from '@/lib/useUndoDelete';
import {
  amountInputProps, cardCls, ConfirmDialog, type ConfirmData, Field, formatINR, ghostBtn, inputCls, labelCls,
  ListSkeleton, LoadError, Modal, PageHeader, primaryBtn, shortDate, SlowSaveHint, todayISO,
} from '@/components/ui';

// Web version of the mobile Settlements screen: tabs that track money lent to /
// borrowed from a person. Linked transactions are re-typed TRANSFER on the
// server, so they drop out of income/expense totals.

type Direction = 'SENT' | 'RECEIVED';
type Kind = 'PRINCIPAL' | 'REPAYMENT';

interface SettlementEntry {
  id: string;
  kind: Kind;
  amount: number;
  occurredAt: string;
  note: string | null;
  transaction: { id: string; merchant: string; amount: number; date: string; type: string } | null;
}

interface SettlementItem {
  id: string;
  personName: string;
  direction: Direction;
  status: 'PENDING' | 'SETTLED' | 'CANCELLED';
  note: string | null;
  transferredAt: string;
  settledAt: string | null;
  totalPrincipal: number;
  totalRepaid: number;
  outstanding: number;
  entries: SettlementEntry[];
}

interface RecentTx {
  id: string;
  merchant: string;
  amount: number;
  date: string;
  type: string;
}

function timeAgo(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 30) return `${d}d ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

// Which real transaction type a leg links to.
function targetTxType(direction: Direction, kind: Kind) {
  if (direction === 'SENT') return kind === 'PRINCIPAL' ? 'DEBIT' : 'CREDIT';
  return kind === 'PRINCIPAL' ? 'CREDIT' : 'DEBIT';
}

function useRecentTxs() {
  const { getToken } = useAuth();
  return useQuery<{ data: RecentTx[] }>({
    queryKey: ['transactions', 'recent-for-settle'],
    queryFn: async () => apiFetch('/transactions?limit=50&sortBy=date&sortOrder=desc', (await getToken())!),
  });
}

export default function SettlementsManager() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [adding, setAdding] = useState(false);
  const [leg, setLeg] = useState<{ item: SettlementItem; kind: Kind } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<SettlementItem[]>({
    queryKey: ['settlements'],
    queryFn: async () => apiFetch('/settlements', (await getToken())!),
  });

  // Deleting a tab: hidden at once, sent to the server when the Undo window closes.
  const undo = useUndoDelete<SettlementItem>({
    commit: async item => apiFetch(`/settlements/${item.id}`, (await getToken())!, { method: 'DELETE' }),
    label: item => `tab with ${item.personName}`,
    onDone: () => invalidateAll(),
  });

  const all = (data ?? []).filter(x => !undo.isHidden(x.id));
  const pending = all.filter(x => x.status === 'PENDING');
  const history = all.filter(x => x.status !== 'PENDING');
  const owedToMe = pending.filter(x => x.direction === 'SENT').reduce((s, x) => s + x.outstanding, 0);
  const iOwe = pending.filter(x => x.direction === 'RECEIVED').reduce((s, x) => s + x.outstanding, 0);

  function invalidateAll() {
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['banks'] });
    return qc.invalidateQueries({ queryKey: ['settlements'] });
  }

  async function run<T>(action: (token: string) => Promise<T>, onDone: (r: T) => void, failed: string) {
    try {
      const r = await action((await getToken())!);
      invalidateAll();
      onDone(r);
    } catch (e) {
      toast.show(e instanceof Error && e.message ? `${failed}: ${e.message}` : failed, { type: 'error' });
    }
  }

  function settledToast(item: Pick<SettlementItem, 'personName' | 'direction'>) {
    toast.show(
      item.direction === 'SENT'
        ? `🎉 ${item.personName} paid you back in full. Tab moved to History.`
        : `🎉 You’ve paid ${item.personName} back in full. Tab moved to History.`,
      { type: 'success', actionLabel: 'View', onAction: () => setTab('history') },
    );
  }

  function settleFull(item: SettlementItem) {
    setConfirm({
      title: 'Settle in full', icon: '✅', confirmLabel: 'Settle',
      message: `Record ${formatINR(item.outstanding)} ${item.direction === 'SENT' ? 'received back from' : 'repaid to'} ${item.personName}? This closes the tab.`,
      onConfirm: () => run(
        t => apiFetch(`/settlements/${item.id}/settle`, t, { method: 'POST', body: JSON.stringify({ settledAt: new Date().toISOString() }) }),
        () => settledToast(item), 'Couldn’t settle',
      ),
    });
  }

  function removeEntry(item: SettlementItem, entry: SettlementEntry) {
    setConfirm({
      title: 'Remove this transaction?', icon: '↩️', confirmLabel: 'Remove', destructive: true,
      message: 'It will be taken off this tab and restored to its normal type in income/expense.',
      onConfirm: () => run(
        t => apiFetch(`/settlements/${item.id}/entries/${entry.id}`, t, { method: 'DELETE' }),
        () => toast.show('Transaction removed from the tab', { type: 'success' }), 'Couldn’t remove it',
      ),
    });
  }

  function deleteTab(item: SettlementItem) {
    // Its linked transactions go back to normal income/expense once the delete is sent.
    undo.remove(item, `Tab with ${item.personName} deleted · linked transactions go back to income/expense`);
  }

  function reopen(item: SettlementItem) {
    const last = [...item.entries].reverse().find(e => e.kind === 'REPAYMENT');
    if (!last) return;
    setConfirm({
      title: 'Reopen this tab?', icon: '↩️', confirmLabel: 'Reopen',
      message:
        `This undoes the last return of ${formatINR(last.amount)} (${shortDate(last.occurredAt)}) and moves the tab with ${item.personName} back to Pending.` +
        (last.transaction ? ' Its linked transaction goes back to normal income/expense.' : ''),
      onConfirm: () => run(
        t => apiFetch<SettlementItem>(`/settlements/${item.id}/reopen`, t, { method: 'POST' }),
        updated => updated.status === 'PENDING'
          ? toast.show(`Tab with ${item.personName} is back in Pending`, { type: 'success', actionLabel: 'View', onAction: () => setTab('pending') })
          : toast.show('Last return undone, but the tab is still fully paid', { type: 'info' }),
        'Couldn’t reopen the tab',
      ),
    });
  }

  function legSaved(updated: SettlementItem, kind: Kind) {
    setLeg(null);
    invalidateAll();
    if (updated.status === 'SETTLED') { settledToast(updated); return; }
    const left = `${formatINR(updated.outstanding)} ${updated.direction === 'SENT' ? 'still owed to you' : 'still to pay'}`;
    toast.show(kind === 'REPAYMENT' ? `Return recorded · ${left}` : `Added to ${updated.personName}’s tab · ${left}`, { type: 'success' });
  }

  const shown = tab === 'pending' ? pending : history;

  return (
    <>
      <PageHeader
        title="Settlements"
        subtitle="Money lent to or borrowed from people. Linked transactions stay out of your income and expenses."
        action={<button onClick={() => setAdding(true)} className={primaryBtn}>＋ New tab</button>}
      />

      {pending.length > 0 && (
        <div className="grid grid-cols-2 gap-4 mb-6 max-w-xl">
          <div className="rounded-2xl border-2 border-emerald-400/60 bg-emerald-50 dark:bg-emerald-500/10 p-4 text-center">
            <p className="text-xs font-bold text-emerald-600">💸 Owed to me</p>
            <p className="text-2xl font-extrabold text-emerald-600 mt-1">{formatINR(owedToMe)}</p>
          </div>
          <div className="rounded-2xl border-2 border-rose-400/60 bg-rose-50 dark:bg-rose-500/10 p-4 text-center">
            <p className="text-xs font-bold text-rose-600">🤝 I owe</p>
            <p className="text-2xl font-extrabold text-rose-600 mt-1">{formatINR(iOwe)}</p>
          </div>
        </div>
      )}

      {isLoading && <div className="max-w-xl"><ListSkeleton rows={3} label="Loading settlements" /></div>}
      {isError && !data && <LoadError what="your settlements" onRetry={() => refetch()} className="max-w-xl" />}

      {!isLoading && !isError && all.length === 0 && (
        <div className={`${cardCls} p-8 text-center max-w-xl`}>
          <p className="text-4xl">🔄</p>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mt-2">How Settlements work</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 leading-relaxed">
            A tab tracks money that moves between you and a person but isn’t real spending, like lending a friend money.
            Add every transfer (you can add <b className="text-indigo-500">several</b>), and record returns as they come, even one
            return that covers many sends. Every linked transaction is excluded from your income and expense totals.
          </p>
        </div>
      )}

      {all.length > 0 && (
        <div className="flex gap-2 mb-4">
          {(['pending', 'history'] as const).map(t => {
            const n = t === 'pending' ? pending.length : history.length;
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold border ${tab === t ? 'border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-200' : 'border-gray-200 dark:border-white/10 text-gray-500'}`}
              >
                {t === 'pending' ? 'Pending' : 'History'} {n > 0 ? `(${n})` : ''}
              </button>
            );
          })}
        </div>
      )}

      {all.length > 0 && shown.length === 0 && (
        <p className="text-gray-400 text-sm py-8">{tab === 'pending' ? 'No pending settlements' : 'No settlement history yet'}</p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {shown.map(item => (
          <SettlementCard
            key={item.id}
            item={item}
            onAddSend={() => setLeg({ item, kind: 'PRINCIPAL' })}
            onReturn={() => setLeg({ item, kind: 'REPAYMENT' })}
            onSettle={() => settleFull(item)}
            onRemoveEntry={e => removeEntry(item, e)}
            onDelete={() => deleteTab(item)}
            onReopen={() => reopen(item)}
          />
        ))}
      </div>

      {adding && (
        <AddSettlementModal
          onClose={() => setAdding(false)}
          onSaved={created => {
            setAdding(false);
            invalidateAll();
            toast.show(`Tab with ${created.personName} created`, { type: 'success' });
          }}
        />
      )}
      {leg && <LegModal item={leg.item} kind={leg.kind} onClose={() => setLeg(null)} onSaved={u => legSaved(u, leg.kind)} />}
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

function SettlementCard({ item, onAddSend, onReturn, onSettle, onRemoveEntry, onDelete, onReopen }: {
  item: SettlementItem;
  onAddSend: () => void; onReturn: () => void; onSettle: () => void;
  onRemoveEntry: (e: SettlementEntry) => void; onDelete: () => void; onReopen: () => void;
}) {
  const sent = item.direction === 'SENT';
  const pending = item.status === 'PENDING';
  const settled = item.status === 'SETTLED';
  return (
    <div className={`${cardCls} p-5 space-y-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center ${sent ? 'bg-rose-100 dark:bg-rose-500/15' : 'bg-emerald-100 dark:bg-emerald-500/15'}`}>
            {sent ? '📤' : '📥'}
          </div>
          <div>
            <p className="font-bold text-gray-900 dark:text-white">{item.personName}</p>
            <p className="text-xs text-gray-500">{sent ? 'You lent' : 'You borrowed'} · {timeAgo(item.transferredAt)}</p>
          </div>
        </div>
        <span className={`text-xs font-bold px-2 py-1 rounded-lg ${pending ? 'bg-amber-100 text-amber-600 dark:bg-amber-500/15' : settled ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15' : 'bg-gray-100 text-gray-500 dark:bg-white/10'}`}>
          {pending ? '⏳ Pending' : settled ? '✅ Settled' : '✗ Cancelled'}
        </span>
      </div>

      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold text-gray-500">
          {pending ? (sent ? 'Still owed to you' : 'You still owe') : `Total ${sent ? 'lent' : 'borrowed'}`}
        </span>
        <span className={`text-xl font-extrabold ${!pending ? 'text-gray-900 dark:text-white' : sent ? 'text-emerald-600' : 'text-rose-600'}`}>
          {formatINR(pending ? item.outstanding : item.totalPrincipal)}
        </span>
      </div>
      <p className="text-xs text-gray-500">{sent ? 'Sent' : 'Received'} {formatINR(item.totalPrincipal)} · Returned {formatINR(item.totalRepaid)}</p>

      <div className="space-y-1.5">
        {item.entries.map(e => {
          const principal = e.kind === 'PRINCIPAL';
          const out = principal ? sent : !sent;
          const label = e.transaction ? e.transaction.merchant : principal ? 'Manual amount' : 'Return (manual)';
          return (
            <div key={e.id} className="flex items-center gap-2 rounded-lg border border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5 px-3 py-2">
              <span className="text-sm">{out ? '📤' : '📥'}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{principal ? '' : '↩ '}{label}</p>
                <p className="text-[11px] text-gray-500">{shortDate(e.occurredAt)}{e.transaction ? ' · 🔗 linked' : ''}</p>
              </div>
              <span className={`text-sm font-bold ${principal ? 'text-gray-900 dark:text-white' : 'text-emerald-600'}`}>
                {principal ? '' : '+'}{formatINR(e.amount)}
              </span>
              {pending && !e.id.startsWith('legacy-') && (
                <button onClick={() => onRemoveEntry(e)} aria-label="Remove from tab" className="text-rose-500 font-bold px-1 hover:text-rose-700">✕</button>
              )}
            </div>
          );
        })}
      </div>

      {item.note && <p className="text-xs italic text-gray-500">📝 {item.note}</p>}

      {pending ? (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onAddSend} className="rounded-lg py-2 text-sm font-bold text-indigo-600 bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30">＋ {sent ? 'Send' : 'Receipt'}</button>
          <button onClick={onReturn} className="rounded-lg py-2 text-sm font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">＋ Return</button>
          <button onClick={onSettle} className="rounded-lg py-2 text-sm font-extrabold text-white bg-emerald-500 hover:bg-emerald-600">✅ Settle in full</button>
          <button onClick={onDelete} className="rounded-lg py-2 text-sm font-bold text-rose-500 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">🗑 Delete</button>
        </div>
      ) : (
        <div className="flex gap-2">
          {settled && item.entries.some(e => e.kind === 'REPAYMENT') && (
            <button onClick={onReopen} className="flex-1 rounded-lg py-2 text-sm font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">↩ Reopen</button>
          )}
          <button onClick={onDelete} className="flex-1 rounded-lg py-2 text-sm font-bold text-rose-500 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">🗑 Delete tab</button>
        </div>
      )}
    </div>
  );
}

// ─── New tab ─────────────────────────────────────────────────────────────────

interface Leg { key: number; amountStr: string; fullAmount?: number; transactionId?: string; label: string; occurredAt: string }

function AddSettlementModal({ onClose, onSaved }: { onClose: () => void; onSaved: (c: { personName: string }) => void }) {
  const { getToken } = useAuth();
  const keyRef = useRef(1);
  const [personName, setPersonName] = useState('');
  const [direction, setDirection] = useState<Direction>('SENT');
  const [note, setNote] = useState('');
  const [legs, setLegs] = useState<Leg[]>([]);
  const [manual, setManual] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { data: txData } = useRecentTxs();

  const wanted = direction === 'SENT' ? 'DEBIT' : 'CREDIT';
  const added = new Set(legs.map(l => l.transactionId).filter(Boolean));
  const txs = (txData?.data ?? []).filter(t => t.type === wanted && !added.has(t.id));
  const share = (l: Leg) => parseFloat(l.amountStr) || 0;
  const total = legs.reduce((s, l) => s + share(l), 0);

  function changeDirection(d: Direction) { setDirection(d); setLegs([]); setShowPicker(false); }

  function addManual() {
    const a = parseFloat(manual);
    if (!manual || isNaN(a) || a <= 0) { setError('Enter a valid amount to add.'); return; }
    setError('');
    setLegs(p => [...p, { key: keyRef.current++, amountStr: manual, label: 'Manual amount', occurredAt: new Date().toISOString() }]);
    setManual('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!personName.trim()) { setError('Person name is required.'); return; }
    if (legs.length === 0) { setError('Add at least one transfer.'); return; }
    if (legs.some(l => share(l) <= 0)) { setError('Every row needs an amount above 0.'); return; }
    setSaving(true);
    setError('');
    try {
      const created = await apiFetch<{ personName: string }>('/settlements', (await getToken())!, {
        method: 'POST',
        body: JSON.stringify({
          personName: personName.trim(),
          direction,
          ...(note.trim() && { note: note.trim() }),
          principals: legs.map(l => ({
            amount: l.fullAmount ? Math.min(share(l), l.fullAmount) : share(l),
            occurredAt: l.occurredAt,
            ...(l.transactionId && { transactionId: l.transactionId }),
          })),
        }),
      });
      onSaved(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="New settlement tab" onClose={onClose} wide dirty={!saving && (!!personName.trim() || !!note.trim() || legs.length > 0 || !!manual)}>
      <form onSubmit={submit} className="space-y-4">
        <div role="group" aria-label="What happened?">
          <span className={labelCls}>What happened?</span>
          <div className="grid grid-cols-2 gap-2">
            {(['SENT', 'RECEIVED'] as const).map(d => (
              <button key={d} type="button" onClick={() => changeDirection(d)} aria-pressed={direction === d}
                className={`rounded-xl border py-2.5 text-sm font-semibold ${direction === d ? 'border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-200' : 'border-gray-200 dark:border-gray-600 text-gray-500'}`}>
                {d === 'SENT' ? '📤 I sent money' : '📥 I received money'}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-2">
            {direction === 'SENT'
              ? 'You sent money and expect it back. Add every send; they’re excluded from expenses.'
              : 'You received money and plan to return it. Add every receipt; they’re excluded from income.'}
          </p>
        </div>

        <Field label="Person / contact">
          <input className={inputCls} value={personName} onChange={e => setPersonName(e.target.value)} placeholder="e.g. Ravi, Mom, Colleague" maxLength={100} />
        </Field>

        <div role="group" aria-label={`${direction === 'SENT' ? 'Sends' : 'Receipts'} on this tab`}>
          <span className={labelCls}>{direction === 'SENT' ? 'Sends' : 'Receipts'} on this tab</span>
          {legs.length === 0 ? (
            <p className="text-xs text-gray-400">None yet. Pick transactions or add an amount below.</p>
          ) : (
            <div className="space-y-2">
              {legs.map(l => {
                const s = share(l);
                const rest = l.fullAmount && s > 0 && s < l.fullAmount - 0.005 ? l.fullAmount - s : 0;
                return (
                  <div key={l.key}>
                    <div className="flex items-center gap-2">
                      <span className="flex-1 text-sm text-gray-800 dark:text-gray-200 truncate">{l.transactionId ? '🔗 ' : '✏️ '}{l.label}</span>
                      <input
                        type="number" min="0.01" step="0.01" {...amountInputProps} value={l.amountStr}
                        onChange={e => setLegs(p => p.map(x => x.key === l.key ? { ...x, amountStr: e.target.value } : x))}
                        className="w-28 text-right border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg px-2 py-1 text-sm"
                        aria-label={`Amount for ${l.label}`}
                      />
                      <button type="button" onClick={() => setLegs(p => p.filter(x => x.key !== l.key))} className="text-rose-500 font-bold" aria-label={`Remove ${l.label}`}>✕</button>
                    </div>
                    {rest > 0 && (
                      <p className="text-[11px] text-amber-600 mt-0.5">✂️ of {formatINR(l.fullAmount!)} · {formatINR(rest)} stays your {direction === 'SENT' ? 'expense' : 'income'}</p>
                    )}
                  </div>
                );
              })}
              <div className="flex justify-between text-sm font-bold border-t border-gray-100 dark:border-white/10 pt-2">
                <span className="text-gray-500">On the tab</span>
                <span className="text-gray-900 dark:text-white">{formatINR(total)}</span>
              </div>
            </div>
          )}
        </div>

        <div>
          <button type="button" onClick={() => setShowPicker(v => !v)} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
            {showPicker ? '▲ Hide transactions' : '＋ Add from recent transactions'}
          </button>
          {showPicker && (
            <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-gray-100 dark:border-white/10">
              {txs.length === 0 ? (
                <p className="text-xs text-gray-400 p-3">No {wanted.toLowerCase()} transactions available.</p>
              ) : txs.slice(0, 15).map(tx => (
                <button key={tx.id} type="button"
                  onClick={() => { setLegs(p => [...p, { key: keyRef.current++, amountStr: String(tx.amount), fullAmount: tx.amount, transactionId: tx.id, label: tx.merchant, occurredAt: tx.date }]); setShowPicker(false); }}
                  className="w-full flex justify-between gap-3 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700 border-b last:border-0 border-gray-100 dark:border-white/5">
                  <span className="min-w-0">
                    <span className="block text-sm text-gray-900 dark:text-white truncate">{tx.merchant}</span>
                    <span className="block text-xs text-gray-500">{shortDate(tx.date)}</span>
                  </span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">+ {formatINR(tx.amount)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <input type="number" min="0.01" step="0.01" {...amountInputProps} aria-label="Amount to add (₹)" className={inputCls} placeholder="Or type an amount (₹)" value={manual} onChange={e => setManual(e.target.value)} />
          <button type="button" onClick={addManual} className={ghostBtn}>Add</button>
        </div>

        <Field label={<>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></>}>
          <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Shared dinner, lent for petrol…" maxLength={300} />
        </Field>

        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>
            {saving ? 'Creating…' : `Create tab${legs.length ? ` · ${formatINR(total)}` : ''}`}
          </button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}

// ─── Add a send / record a return ───────────────────────────────────────────

function LegModal({ item, kind, onClose, onSaved }: {
  item: SettlementItem; kind: Kind; onClose: () => void; onSaved: (u: SettlementItem) => void;
}) {
  const { getToken } = useAuth();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { data: txData } = useRecentTxs();

  const isReturn = kind === 'REPAYMENT';
  const wanted = targetTxType(item.direction, kind);
  const txs = (txData?.data ?? []).filter(t => t.type === wanted);
  const linked = linkedId ? txs.find(t => t.id === linkedId) : null;
  const amt = parseFloat(amount);
  const remainder = linked && amt > 0 && amt < linked.amount - 0.005 ? linked.amount - amt : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount || isNaN(amt) || amt <= 0) { setError('Enter a valid amount.'); return; }
    setSaving(true);
    setError('');
    try {
      const updated = await apiFetch<SettlementItem>(`/settlements/${item.id}/entries`, (await getToken())!, {
        method: 'POST',
        body: JSON.stringify({
          kind, amount: amt,
          // Keep the picked date, at the current time of day.
          occurredAt: new Date(`${date}T${new Date().toTimeString().slice(0, 8)}`).toISOString(),
          ...(linkedId && { transactionId: linkedId }),
        }),
      });
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isReturn ? 'Record a return' : 'Add another send'}
      subtitle={isReturn
        ? `Money coming back from ${item.personName}. Link the real transaction so it stays out of your income/expense.`
        : `Another transfer with ${item.personName}. It joins this tab and is excluded from expense.`}
      onClose={onClose}
      dirty={!saving && (!!amount || !!linkedId || date !== todayISO())}
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="leg-amount" className={labelCls}>Amount on this tab (₹)</label>
          <input id="leg-amount" type="number" min="0.01" step="0.01" autoFocus {...amountInputProps} className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" />
          {linked && <p className="text-xs text-gray-500 mt-1">Transaction is {formatINR(linked.amount)}. Lower this if only part of it is theirs.</p>}
          {remainder > 0 && (
            <p className="text-xs text-amber-600 mt-1">
              ✂️ Split: {formatINR(amt)} goes on this tab; the remaining {formatINR(remainder)} stays your {isReturn ? 'income' : 'expense'}.
            </p>
          )}
        </div>
        <Field label="Date">
          <input type="date" className={inputCls} value={date} max={todayISO()} onChange={e => setDate(e.target.value)} />
        </Field>
        <div role="group" aria-label="Link to transaction">
          <span className={labelCls}>Link to transaction <span className="text-gray-300 dark:text-gray-500">(optional)</span></span>
          {linked ? (
            <button type="button" onClick={() => setLinkedId(null)} aria-label={`Unlink ${linked.merchant}`} className="w-full flex justify-between rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 px-3 py-2.5 text-sm text-indigo-700 dark:text-indigo-200">
              <span className="truncate">🔗 {linked.merchant} · {formatINR(linked.amount)}</span><span>✕</span>
            </button>
          ) : (
            <button type="button" onClick={() => setShowPicker(v => !v)} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
              {showPicker ? '▲ Hide transactions' : '▼ Pick from recent transactions'}
            </button>
          )}
          {showPicker && !linked && (
            <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-gray-100 dark:border-white/10">
              {txs.length === 0 ? (
                <p className="text-xs text-gray-400 p-3">No {wanted.toLowerCase()} transactions found.</p>
              ) : txs.slice(0, 15).map(tx => (
                <button key={tx.id} type="button"
                  onClick={() => { setLinkedId(tx.id); setAmount(String(tx.amount)); setDate(todayISO(new Date(tx.date))); setShowPicker(false); }}
                  className="w-full flex justify-between gap-3 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-700 border-b last:border-0 border-gray-100 dark:border-white/5">
                  <span className="min-w-0">
                    <span className="block text-sm text-gray-900 dark:text-white truncate">{tx.merchant}</span>
                    <span className="block text-xs text-gray-500">{shortDate(tx.date)}</span>
                  </span>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{formatINR(tx.amount)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Saving…' : isReturn ? 'Add return' : 'Add send'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
