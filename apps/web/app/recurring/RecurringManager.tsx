'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import TransactionPicker, { type PickerTx } from '@/components/TransactionPicker';
import {
  cardCls, Chips, ConfirmDialog, type ConfirmData, dueLabel, formatINR, ghostBtn, inputCls, labelCls,
  Modal, PageHeader, primaryBtn, SlowSaveHint, todayISO, daysFromToday,
} from '@/components/ui';

// Web version of the mobile Recurring screen: bills, subscriptions, rent and
// salary on a schedule. "Mark paid" links the real bank transaction.

type Frequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';
type TxType = 'DEBIT' | 'CREDIT';

interface RecurringItem {
  id: string;
  name: string;
  amount: number;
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
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  const { data, isLoading } = useQuery<RecurringItem[]>({
    queryKey: ['recurring'],
    queryFn: async () => apiFetch('/recurring', (await getToken())!),
  });

  const items = [...(data ?? [])].sort((a, b) => +new Date(a.nextDueDate) - +new Date(b.nextDueDate));
  const monthlyBills = items.filter(i => i.type === 'DEBIT' && i.frequency === 'MONTHLY').reduce((s, i) => s + i.amount, 0);

  async function pay(item: RecurringItem, tx: PickerTx | null) {
    setPaying(null);
    try {
      const res = await apiFetch<{ linkResult?: { transactionId: string | null; autoCreated: boolean } }>(
        `/recurring/${item.id}/pay`, (await getToken())!,
        { method: 'POST', body: JSON.stringify(tx ? { transactionId: tx.id } : {}) },
      );
      qc.invalidateQueries({ queryKey: ['recurring'] });
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['banks'] });
      const linked = res.linkResult?.transactionId && !res.linkResult.autoCreated;
      toast.show(
        linked ? `🔗 “${item.name}” marked paid, linked to your bank transaction.` : `✅ “${item.name}” marked paid and recorded as a new transaction.`,
        { type: 'success' },
      );
    } catch (e) {
      toast.show(e instanceof Error ? `Couldn’t mark it paid: ${e.message}` : 'Couldn’t mark it paid', { type: 'error' });
    }
  }

  function remove(item: RecurringItem) {
    setConfirm({
      title: 'Delete recurring', icon: '🗑️', confirmLabel: 'Delete', destructive: true,
      message: `Delete "${item.name}"? This cannot be undone.`,
      onConfirm: async () => {
        try {
          await apiFetch(`/recurring/${item.id}`, (await getToken())!, { method: 'DELETE' });
          qc.invalidateQueries({ queryKey: ['recurring'] });
          toast.show(`Deleted “${item.name}”`, { type: 'success' });
        } catch (e) {
          toast.show(e instanceof Error ? `Couldn’t delete: ${e.message}` : 'Couldn’t delete', { type: 'error' });
        }
      },
    });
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
        <p className="text-xs opacity-80 mt-1">{items.length} item{items.length === 1 ? '' : 's'}</p>
      </div>

      {isLoading && <p className="text-gray-400 text-sm">Loading…</p>}
      {!isLoading && items.length === 0 && (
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
                  {item.type === 'CREDIT' ? '+' : '−'}{formatINR(item.amount)}
                </p>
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
          suggestAmount={paying.amount}
          title="Mark paid: link a transaction"
          subtitle={`${formatINR(paying.amount)} · ${paying.name}`}
          onClose={() => setPaying(null)}
          onPick={tx => pay(paying, tx)}
        />
      )}
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

function RecurringForm({ editing, onClose, onSaved }: { editing: RecurringItem | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const { getToken } = useAuth();
  const [name, setName] = useState(editing?.name ?? '');
  const [amount, setAmount] = useState(editing ? String(editing.amount) : '');
  const [type, setType] = useState<TxType>(editing?.type ?? 'DEBIT');
  const [frequency, setFrequency] = useState<Frequency>(editing?.frequency ?? 'MONTHLY');
  const [dayOfMonth, setDayOfMonth] = useState(String(editing?.dayOfMonth ?? 1));
  const [dayOfWeek, setDayOfWeek] = useState(editing?.dayOfWeek ?? 1);
  const [startDate, setStartDate] = useState(editing ? editing.startDate.slice(0, 10) : todayISO());
  const [categoryId, setCategoryId] = useState(editing?.category?.id ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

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
          body: JSON.stringify({ name: name.trim(), amount: amt, note: note.trim(), ...(categoryId && { categoryId }) }),
        });
        onSaved(`Saved “${name.trim()}”`);
      } else {
        const body: Record<string, unknown> = {
          name: name.trim(), amount: amt, type, frequency,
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
    <Modal title={editing ? 'Edit recurring' : 'Add recurring'} subtitle={locked ? 'The type and schedule can’t be changed after creating it.' : undefined} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className={labelCls}>Type</label>
          <Chips options={[{ value: 'DEBIT' as TxType, label: '💸 Bill / expense' }, { value: 'CREDIT' as TxType, label: '💵 Income' }]} value={type} onChange={setType} disabled={locked} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Name</label>
            <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Rent, Netflix, Salary" maxLength={120} />
          </div>
          <div>
            <label className={labelCls}>Amount (₹)</label>
            <input type="number" min="0.01" step="0.01" className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" />
          </div>
        </div>
        <div>
          <label className={labelCls}>Repeats</label>
          <Chips
            options={[{ value: 'WEEKLY' as Frequency, label: 'Weekly' }, { value: 'MONTHLY' as Frequency, label: 'Monthly' }, { value: 'YEARLY' as Frequency, label: 'Yearly' }]}
            value={frequency} onChange={setFrequency} disabled={locked}
          />
        </div>
        {!locked && frequency === 'MONTHLY' && (
          <div>
            <label className={labelCls}>Day of month (1–28)</label>
            <input type="number" min="1" max="28" className={inputCls} value={dayOfMonth} onChange={e => setDayOfMonth(e.target.value)} />
          </div>
        )}
        {!locked && frequency === 'WEEKLY' && (
          <div>
            <label className={labelCls}>Day of week</label>
            <Chips options={DAY_NAMES.map((d, i) => ({ value: String(i), label: d }))} value={String(dayOfWeek)} onChange={v => setDayOfWeek(Number(v))} />
          </div>
        )}
        {!locked && (
          <div>
            <label className={labelCls}>Starts on</label>
            <input type="date" className={inputCls} value={startDate} onChange={e => setStartDate(e.target.value)} />
          </div>
        )}
        {categories && categories.length > 0 && (
          <div>
            <label className={labelCls}>Category <span className="text-gray-300">(optional)</span></label>
            <Chips
              options={[{ value: '', label: 'None' }, ...categories.map(c => ({ value: c.id, label: `${c.icon ?? ''} ${c.name}`.trim() }))]}
              value={categoryId} onChange={setCategoryId}
            />
          </div>
        )}
        <div>
          <label className={labelCls}>Note <span className="text-gray-300">(optional)</span></label>
          <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={500} />
        </div>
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
