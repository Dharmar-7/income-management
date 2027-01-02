'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import TransactionPicker, { type PickerTx } from '@/components/TransactionPicker';
import { useUndoDelete } from '@/lib/useUndoDelete';
import {
  amountInputProps, cardCls, Chips, dueLabel, Field, formatINR, ghostBtn, inputCls, labelCls,
  ListSkeleton, LoadError, Modal, PageHeader, primaryBtn, SlowSaveHint, todayISO, daysFromToday,
} from '@/components/ui';

// Web version of the mobile Recurring screen: bills, subscriptions, rent and
// salary on a schedule. "Mark paid" links the real bank transaction.
// Bills whose amount varies (Wi-Fi, electricity) show an estimate (≈) and ask
// what it really was when you record a payment; that becomes the next estimate.

type Frequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';
type TxType = 'DEBIT' | 'CREDIT';

interface RecurringItem {
  id: string;
  name: string;
  amount: number;          // fixed: the amount; varies: the estimate (last paid)
  variableAmount?: boolean;
  type: TxType;
  frequency: Frequency;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  startDate: string;
  nextDueDate: string;
  isActive: boolean;
  note: string | null;
  category: { id: string; name: string; icon: string | null } | null;
}

interface Category { id: string; name: string; icon: string | null }

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}
function frequencyLabel(i: RecurringItem) {
  if (i.frequency === 'WEEKLY') return `Every ${DAY_NAMES[i.dayOfWeek ?? 0]}`;
  if (i.frequency === 'MONTHLY') return `${ordinal(i.dayOfMonth ?? 1)} of every month`;
  return 'Every year';
}
function urgency(iso: string) {
  const d = daysFromToday(iso);
  if (d < 0) return 'text-rose-500';
  if (d <= 3) return 'text-amber-500';
  return 'text-gray-500';
}

export default function RecurringManager() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<{ editing: RecurringItem | null } | null>(null);
  const [paying, setPaying] = useState<RecurringItem | null>(null);
  const [asking, setAsking] = useState<RecurringItem | null>(null); // "How much this time?" for a varying bill

  const { data, isLoading, isError, refetch } = useQuery<RecurringItem[]>({
    queryKey: ['recurring'],
    queryFn: async () => apiFetch('/recurring', (await getToken())!),
  });

  // Delete with Undo: the server delete waits until the Undo window closes.
  const undo = useUndoDelete<RecurringItem>({
    commit: async item => apiFetch(`/recurring/${item.id}`, (await getToken())!, { method: 'DELETE' }),
    label: item => item.name,
    onDone: () => qc.invalidateQueries({ queryKey: ['recurring'] }),
  });

  const items = (data ?? []).filter(i => !undo.isHidden(i.id)).sort((a, b) => +new Date(a.nextDueDate) - +new Date(b.nextDueDate));
  const monthly = items.filter(i => i.type === 'DEBIT' && i.frequency === 'MONTHLY');
  const monthlyBills = monthly.reduce((s, i) => s + i.amount, 0);
  const hasEstimates = monthly.some(i => i.variableAmount);

  // Picker result: a linked bank transaction carries its own amount; recording
  // without linking asks a varying bill for this time's amount first.
  function picked(item: RecurringItem, tx: PickerTx | null) {
    setPaying(null);
    if (!tx && item.variableAmount) setAsking(item);
    else pay(item, tx);
  }

  async function pay(item: RecurringItem, tx: PickerTx | null, amount?: number) {
    setPaying(null);
    setAsking(null);
    try {
      const res = await apiFetch<{ linkResult?: { transactionId: string | null; autoCreated: boolean }; paidAmount?: number }>(
        `/recurring/${item.id}/pay`, (await getToken())!,
        { method: 'POST', body: JSON.stringify(tx ? { transactionId: tx.id } : amount != null ? { amount } : {}) },
      );
      qc.invalidateQueries({ queryKey: ['recurring'] });
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['banks'] });
      const linked = res.linkResult?.transactionId && !res.linkResult.autoCreated;
      const next = item.variableAmount && res.paidAmount != null ? ` Next time’s estimate: ${formatINR(res.paidAmount)}.` : '';
      toast.show(
        (linked ? `🔗 “${item.name}” marked paid, linked to your bank transaction.` : `✅ “${item.name}” marked paid and recorded as a new transaction.`) + next,
        { type: 'success' },
      );
    } catch (e) {
      toast.show(e instanceof Error ? `Couldn’t mark it paid: ${e.message}` : 'Couldn’t mark it paid', { type: 'error' });
    }
  }

  function remove(item: RecurringItem) {
    undo.remove(item);
  }

  return (
    <>
      <PageHeader
        title="Recurring"
        subtitle="Bills, subscriptions, rent and salary that repeat on a schedule."
        action={<button onClick={() => setForm({ editing: null })} className={primaryBtn}>＋ Add recurring</button>}
      />

      <div className="rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white p-5 mb-6 max-w-sm">
        <p className="text-xs font-semibold opacity-90">Monthly recurring bills</p>
        <p className="text-3xl font-extrabold mt-1">{formatINR(monthlyBills)}</p>
        <p className="text-xs opacity-80 mt-1">
          {items.length} item{items.length === 1 ? '' : 's'}{hasEstimates ? ' · includes estimates for bills that vary' : ''}
        </p>
      </div>

      {isLoading && <div className="max-w-xl"><ListSkeleton rows={3} label="Loading recurring" /></div>}
      {isError && !data && <LoadError what="your recurring items" onRetry={() => refetch()} className="max-w-xl" />}
      {!isLoading && !isError && items.length === 0 && (
        <div className={`${cardCls} p-8 text-center max-w-xl`}>
          <p className="text-4xl">🔄</p>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mt-2">No recurring transactions</h3>
          <p className="text-sm text-gray-500 mt-1">Add bills, subscriptions and rent that repeat on a schedule.</p>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {items.map(item => (
          <div key={item.id} className={`${cardCls} p-4 space-y-3`}>
            <div className="flex items-start justify-between gap-3">
              <button onClick={() => setForm({ editing: item })} className="flex items-center gap-3 text-left min-w-0" title="Edit">
                <span className="text-2xl">{item.category?.icon ?? (item.type === 'CREDIT' ? '💵' : '📅')}</span>
                <span className="min-w-0">
                  <span className="block font-bold text-gray-900 dark:text-white truncate">{item.name}</span>
                  <span className="block text-xs text-gray-500">{frequencyLabel(item)}{item.category ? ` · ${item.category.name}` : ''}</span>
                </span>
              </button>
              <div className="text-right shrink-0">
                <p className={`font-extrabold ${item.type === 'CREDIT' ? 'text-emerald-600' : 'text-rose-500'}`}>
                  {item.type === 'CREDIT' ? '+' : '−'}{item.variableAmount ? '≈' : ''}{formatINR(item.amount)}
                </p>
                {item.variableAmount && (
                  <p className="text-[11px] font-semibold text-indigo-500 dark:text-indigo-300" title="The amount changes each time; this is the last one paid">〰 varies</p>
                )}
                <p className={`text-xs font-semibold ${urgency(item.nextDueDate)}`}>{dueLabel(item.nextDueDate)}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setPaying(item)} className="flex-1 rounded-lg py-2 text-sm font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                ✓ Mark {item.type === 'CREDIT' ? 'received' : 'paid'}
              </button>
              <button onClick={() => setForm({ editing: item })} className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-white/10">✏️</button>
              <button onClick={() => remove(item)} className="rounded-lg px-3 py-2 text-sm font-bold text-rose-500 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30" aria-label={`Delete ${item.name}`}>🗑</button>
            </div>
          </div>
        ))}
      </div>

      {form && (
        <RecurringForm
          editing={form.editing}
          onClose={() => setForm(null)}
          onSaved={msg => { setForm(null); qc.invalidateQueries({ queryKey: ['recurring'] }); toast.show(msg, { type: 'success' }); }}
        />
      )}
      {paying && (
        <TransactionPicker
          type={paying.type}
          // A varying bill won't match to the rupee, so don't pin "same amount" ones.
          suggestAmount={paying.variableAmount ? undefined : paying.amount}
          title="Mark paid: link a transaction"
          subtitle={`${paying.variableAmount ? '≈' : ''}${formatINR(paying.amount)} · ${paying.name}${paying.variableAmount ? ' · amount varies' : ''}`}
          onClose={() => setPaying(null)}
          onPick={tx => picked(paying, tx)}
        />
      )}
      {asking && (
        <AmountPrompt
          item={asking}
          onClose={() => setAsking(null)}
          onSave={amt => pay(asking, null, amt)}
        />
      )}
    </>
  );
}

// "How much was it this time?" for a bill whose amount varies.
function AmountPrompt({ item, onClose, onSave }: { item: RecurringItem; onClose: () => void; onSave: (amount: number) => void }) {
  const [amount, setAmount] = useState(String(item.amount));
  const [error, setError] = useState('');
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) { setError('Enter a valid amount.'); return; }
    onSave(amt);
  }
  return (
    <Modal title={`How much was ${item.name} this time?`} subtitle={`Last time it was ${formatINR(item.amount)}.`} onClose={onClose} dirty={amount !== String(item.amount)}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="pay-amount" className={labelCls}>Amount this time (₹)</label>
          <input id="pay-amount" type="number" min="0.01" step="0.01" autoFocus {...amountInputProps} className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} />
          <p className="text-xs text-gray-400 mt-1">This becomes the estimate for next time.</p>
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" className={`flex-1 ${primaryBtn}`}>Mark {item.type === 'CREDIT' ? 'received' : 'paid'}</button>
        </div>
      </form>
    </Modal>
  );
}

function RecurringForm({ editing, onClose, onSaved }: { editing: RecurringItem | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const { getToken } = useAuth();
  const [name, setName] = useState(editing?.name ?? '');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [variable, setVariable] = useState(editing?.variableAmount ?? false);
  const [type, setType] = useState<TxType>(editing?.type ?? 'DEBIT');
  const [frequency, setFrequency] = useState<Frequency>(editing?.frequency ?? 'MONTHLY');
  const [dayOfMonth, setDayOfMonth] = useState(String(editing?.dayOfMonth ?? 1));
  const [dayOfWeek, setDayOfWeek] = useState(editing?.dayOfWeek ?? 1);
  const [startDate, setStartDate] = useState(editing ? todayISO(new Date(editing.startDate)) : todayISO());
  const [categoryId, setCategoryId] = useState(editing?.category?.id ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const snapshot = JSON.stringify([name, amount, variable, type, frequency, dayOfMonth, dayOfWeek, startDate, categoryId, note]);
  const [initial] = useState(snapshot);
  const dirty = snapshot !== initial && !saving;

  const { data: categories } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: async () => apiFetch('/transactions/categories', (await getToken())!),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Name is required.'); return; }
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0) { setError('Enter a valid amount.'); return; }
    setSaving(true);
    setError('');
    try {
      const token = (await getToken())!;
      if (editing) {
        // The server only lets name, amount, category and note change.
        await apiFetch(`/recurring/${editing.id}`, token, {
          method: 'PUT',
          body: JSON.stringify({ name: name.trim(), amount: amt, variableAmount: variable, note: note.trim(), ...(categoryId && { categoryId }) }),
        });
        onSaved(`Saved “${name.trim()}”`);
      } else {
        const body: Record<string, unknown> = {
          name: name.trim(), amount: amt, variableAmount: variable, type, frequency,
          startDate: new Date(startDate).toISOString(),
          ...(categoryId && { categoryId }),
          ...(note.trim() && { note: note.trim() }),
        };
        if (frequency === 'MONTHLY') body.dayOfMonth = Math.min(28, Math.max(1, parseInt(dayOfMonth, 10) || 1));
        if (frequency === 'WEEKLY') body.dayOfWeek = dayOfWeek;
        await apiFetch('/recurring', token, { method: 'POST', body: JSON.stringify(body) });
        onSaved(`Added “${name.trim()}”`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  const locked = !!editing;
  return (
    <Modal title={editing ? 'Edit recurring' : 'Add recurring'} subtitle={locked ? 'The type and schedule can’t be changed after creating it. The amount can — change it any time.' : undefined} onClose={onClose} wide dirty={dirty}>
      <form onSubmit={submit} className="space-y-4">
        <div role="group" aria-label="Type">
          <span className={labelCls}>Type</span>
          <Chips options={[{ value: 'DEBIT' as TxType, label: '💸 Bill / expense' }, { value: 'CREDIT' as TxType, label: '💵 Income' }]} value={type} onChange={setType} disabled={locked} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Rent, Netflix, Salary" maxLength={120} />
          </Field>
          <div>
            <label htmlFor="rec-amount" className={labelCls}>{variable ? 'Usual amount (₹)' : 'Amount (₹)'}</label>
            <input id="rec-amount" type="number" min="0.01" step="0.01" {...amountInputProps} className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" />
          </div>
        </div>
        <div role="group" aria-label="Amount kind">
          <span className={labelCls}>Amount</span>
          <Chips
            options={[{ value: 'fixed', label: '📌 Same every time' }, { value: 'varies', label: '〰 Changes each time' }]}
            value={variable ? 'varies' : 'fixed'}
            onChange={v => setVariable(v === 'varies')}
          />
          {variable && (
            <p className="text-xs text-gray-400 mt-1.5">
              For bills like Wi-Fi or electricity. Put a typical amount above. Each time you mark it paid, Velora asks what it
              really was and uses that as the estimate for next time.
            </p>
          )}
        </div>
        <div role="group" aria-label="Repeats">
          <span className={labelCls}>Repeats</span>
          <Chips
            options={[{ value: 'WEEKLY' as Frequency, label: 'Weekly' }, { value: 'MONTHLY' as Frequency, label: 'Monthly' }, { value: 'YEARLY' as Frequency, label: 'Yearly' }]}
            value={frequency} onChange={setFrequency} disabled={locked}
          />
        </div>
        {!locked && frequency === 'MONTHLY' && (
          <Field label="Day of month (1–28)">
            <input type="number" min="1" max="28" inputMode="numeric" className={inputCls} value={dayOfMonth} onChange={e => setDayOfMonth(e.target.value)} />
          </Field>
        )}
        {!locked && frequency === 'WEEKLY' && (
          <div role="group" aria-label="Day of week">
            <span className={labelCls}>Day of week</span>
            <Chips options={DAY_NAMES.map((d, i) => ({ value: String(i), label: d }))} value={String(dayOfWeek)} onChange={v => setDayOfWeek(Number(v))} />
          </div>
        )}
        {!locked && (
          <Field label="Starts on">
            <input type="date" className={inputCls} value={startDate} onChange={e => setStartDate(e.target.value)} />
          </Field>
        )}
        {categories && categories.length > 0 && (
          <div role="group" aria-label="Category">
            <span className={labelCls}>Category <span className="text-gray-300 dark:text-gray-500">(optional)</span></span>
            <Chips
              options={[{ value: '', label: 'None' }, ...categories.map(c => ({ value: c.id, label: `${c.icon ?? ''} ${c.name}`.trim() }))]}
              value={categoryId} onChange={setCategoryId}
            />
          </div>
        )}
        <Field label={<>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></>}>
          <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={500} />
        </Field>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Saving…' : editing ? 'Save' : 'Add'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
