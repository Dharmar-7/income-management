'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import TransactionPicker, { type PickerTx } from '@/components/TransactionPicker';
import { useUndoDelete } from '@/lib/useUndoDelete';
import {
  amountInputProps, cardCls, Chips, dueLabel, Field, formatINR, ghostBtn, inputCls, labelCls,
  ListSkeleton, LoadError, Modal, PageHeader, primaryBtn, SlowSaveHint, todayISO,
} from '@/components/ui';

// Web version of the mobile Loans screen: track EMIs, pay them (linking the
// bank debit so it isn't counted twice), edit name/note, delete.

type LoanType = 'HOME_LOAN' | 'CAR_LOAN' | 'PERSONAL_LOAN' | 'EDUCATION_LOAN' | 'TWO_WHEELER_LOAN' | 'CREDIT_CARD_EMI' | 'OTHER';

interface LoanItem {
  id: string;
  name: string;
  loanType: LoanType;
  lender: string;
  principalAmount: number;
  interestRate: number;
  tenure: number;
  emiAmount: number;
  emiDay: number;
  startDate: string;
  isActive: boolean;
  note: string | null;
  paidEmis: number;
  remainingEmis: number;
  outstandingBalance: number;
  totalPaid: number;
  progressPercent: number;
  nextEmiDate: string;
}

const LOAN_META: Record<LoanType, { label: string; icon: string }> = {
  HOME_LOAN: { label: 'Home Loan', icon: '🏠' },
  CAR_LOAN: { label: 'Car Loan', icon: '🚗' },
  PERSONAL_LOAN: { label: 'Personal Loan', icon: '💼' },
  EDUCATION_LOAN: { label: 'Education Loan', icon: '🎓' },
  TWO_WHEELER_LOAN: { label: '2-Wheeler Loan', icon: '🏍️' },
  CREDIT_CARD_EMI: { label: 'Credit Card EMI', icon: '💳' },
  OTHER: { label: 'Other', icon: '📋' },
};

type LinkResult = { transactionId: string | null; autoCreated: boolean };

export default function LoansManager() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<{ editing: LoanItem | null } | null>(null);
  const [paying, setPaying] = useState<LoanItem | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<LoanItem[]>({
    queryKey: ['loans'],
    queryFn: async () => apiFetch('/loans', (await getToken())!),
  });

  // Delete with Undo: nothing is removed on the server until the Undo window closes.
  const undo = useUndoDelete<LoanItem>({
    commit: async loan => apiFetch(`/loans/${loan.id}`, (await getToken())!, { method: 'DELETE' }),
    label: loan => loan.name,
    onDone: () => qc.invalidateQueries({ queryKey: ['loans'] }),
  });

  const loans = (data ?? []).filter(l => !undo.isHidden(l.id));
  const active = loans.filter(l => l.isActive);
  const outstanding = active.reduce((s, l) => s + l.outstandingBalance, 0);
  const monthly = active.reduce((s, l) => s + l.emiAmount, 0);

  async function pay(loan: LoanItem, tx: PickerTx | null) {
    setPaying(null);
    try {
      const res = await apiFetch<{ linkResult?: LinkResult }>(`/loans/${loan.id}/pay`, (await getToken())!, {
        method: 'POST', body: JSON.stringify(tx ? { transactionId: tx.id } : {}),
      });
      qc.invalidateQueries({ queryKey: ['loans'] });
      qc.invalidateQueries({ queryKey: ['transactions'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['banks'] });
      const linked = res.linkResult?.transactionId && !res.linkResult.autoCreated;
      toast.show(
        linked ? `🔗 ${loan.name} EMI linked to your bank transaction. No duplicate created.`
          : `💳 ${loan.name} EMI recorded as a new transaction.`,
        { type: 'success' },
      );
    } catch (e) {
      toast.show(e instanceof Error ? `Couldn’t record the EMI: ${e.message}` : 'Couldn’t record the EMI', { type: 'error' });
    }
  }

  function remove(loan: LoanItem) {
    undo.remove(loan, `Deleted “${loan.name}” and its payment history`);
  }

  return (
    <>
      <PageHeader
        title="Loans & EMIs"
        subtitle="Home, car, personal loans and card EMIs: what's left and when the next one is due."
        action={<button onClick={() => setForm({ editing: null })} className={primaryBtn}>＋ Add loan</button>}
      />

      {loans.length > 0 && (
        <div className="grid grid-cols-2 gap-4 mb-6 max-w-xl">
          <div className="rounded-2xl bg-rose-500 text-white p-4">
            <p className="text-xs font-semibold opacity-90">Outstanding</p>
            <p className="text-2xl font-extrabold mt-1">{formatINR(outstanding)}</p>
          </div>
          <div className="rounded-2xl bg-indigo-500 text-white p-4">
            <p className="text-xs font-semibold opacity-90">Monthly EMI</p>
            <p className="text-2xl font-extrabold mt-1">{formatINR(monthly)}</p>
          </div>
        </div>
      )}

      {isLoading && <div className="max-w-xl"><ListSkeleton rows={3} label="Loading loans" /></div>}
      {isError && !data && <LoadError what="your loans" onRetry={() => refetch()} className="max-w-xl" />}
      {!isLoading && !isError && loans.length === 0 && (
        <div className={`${cardCls} p-8 text-center max-w-xl`}>
          <p className="text-4xl">🏦</p>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mt-2">No loans tracked</h3>
          <p className="text-sm text-gray-500 mt-1">Track your home loan, car loan, or any EMI to stay on top of repayments.</p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {loans.map(loan => {
          const meta = LOAN_META[loan.loanType] ?? LOAN_META.OTHER;
          const overdue = new Date(loan.nextEmiDate) < new Date();
          return (
            <div key={loan.id} className={`${cardCls} p-5 space-y-3 ${loan.isActive ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-3">
                <button onClick={() => setForm({ editing: loan })} className="flex items-center gap-3 text-left" title="Edit name / note">
                  <span className="text-2xl">{meta.icon}</span>
                  <span>
                    <span className="block font-bold text-gray-900 dark:text-white">{loan.name}</span>
                    <span className="block text-xs text-gray-500">{meta.label} • {loan.lender}</span>
                  </span>
                </button>
                {!loan.isActive && <span className="text-xs font-bold px-2 py-1 rounded-lg bg-emerald-100 text-emerald-600">Closed</span>}
              </div>
              <div className="h-2 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-violet-500 to-indigo-500" style={{ width: `${Math.min(loan.progressPercent, 100)}%` }} />
              </div>
              <div className="flex justify-between text-xs text-gray-500">
                <span>{loan.paidEmis}/{loan.tenure} EMIs paid ({loan.progressPercent}%)</span>
                <span>{loan.remainingEmis} remaining</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat label="EMI" value={formatINR(loan.emiAmount)} />
                <Stat label="Outstanding" value={formatINR(loan.outstandingBalance)} tone="text-rose-500" />
                <Stat label="Next EMI" value={loan.isActive ? dueLabel(loan.nextEmiDate, 'Due today!') : '—'} tone={overdue && loan.isActive ? 'text-rose-500' : undefined} />
              </div>
              <div className="flex gap-2">
                {loan.isActive && (
                  <button onClick={() => setPaying(loan)} className="flex-1 rounded-lg py-2 text-sm font-bold text-white bg-indigo-500 hover:bg-indigo-600">💳 Pay EMI</button>
                )}
                <button onClick={() => setForm({ editing: loan })} className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-white/10">✏️ Edit</button>
                <button onClick={() => remove(loan)} className="rounded-lg px-3 py-2 text-sm font-bold text-rose-500 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30" aria-label={`Delete ${loan.name}`}>🗑</button>
              </div>
            </div>
          );
        })}
      </div>

      {form && (
        <LoanForm
          editing={form.editing}
          onClose={() => setForm(null)}
          onSaved={msg => { setForm(null); qc.invalidateQueries({ queryKey: ['loans'] }); toast.show(msg, { type: 'success' }); }}
        />
      )}
      {paying && (
        <TransactionPicker
          type="DEBIT"
          suggestAmount={paying.emiAmount}
          title="Pay EMI: link a transaction"
          subtitle={`${formatINR(paying.emiAmount)} · ${paying.name}`}
          onClose={() => setPaying(null)}
          onPick={tx => pay(paying, tx)}
        />
      )}
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 dark:bg-white/5 py-2">
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className={`text-sm font-bold ${tone ?? 'text-gray-900 dark:text-white'}`}>{value}</p>
    </div>
  );
}

function LoanForm({ editing, onClose, onSaved }: { editing: LoanItem | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const { getToken } = useAuth();
  const [loanType, setLoanType] = useState<LoanType>(editing?.loanType ?? 'HOME_LOAN');
  const [name, setName] = useState(editing?.name ?? '');
  const [lender, setLender] = useState(editing?.lender ?? '');
  const [principal, setPrincipal] = useState(editing ? String(editing.principalAmount) : '');
  const [rate, setRate] = useState(editing ? String(editing.interestRate) : '');
  const [tenure, setTenure] = useState(editing ? String(editing.tenure) : '');
  const [emiDay, setEmiDay] = useState(editing ? String(editing.emiDay) : '5');
  const [startDate, setStartDate] = useState(editing ? todayISO(new Date(editing.startDate)) : todayISO());
  const [note, setNote] = useState(editing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [initial] = useState(() => JSON.stringify([loanType, name, lender, principal, rate, tenure, emiDay, startDate, note]));
  const dirty = JSON.stringify([loanType, name, lender, principal, rate, tenure, emiDay, startDate, note]) !== initial;

  // Standard EMI formula: P·r·(1+r)^n / ((1+r)^n − 1), r = monthly rate.
  const emiPreview = useMemo(() => {
    const P = parseFloat(principal);
    const n = parseInt(tenure, 10);
    if (!P || !n || isNaN(P) || isNaN(n)) return null;
    const annual = parseFloat(rate);
    if (!annual) return Math.round(P / n);
    const r = annual / 12 / 100;
    return Math.round((P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1));
  }, [principal, rate, tenure]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Name is required.'); return; }
    if (!editing) {
      if (!lender.trim()) { setError('Lender name is required.'); return; }
      const P = parseFloat(principal);
      if (!principal || isNaN(P) || P <= 0) { setError('Enter a valid loan amount.'); return; }
      const n = parseInt(tenure, 10);
      if (!tenure || isNaN(n) || n < 1) { setError('Enter the tenure in months.'); return; }
      const d = parseInt(emiDay, 10);
      if (isNaN(d) || d < 1 || d > 28) { setError('EMI day must be between 1 and 28.'); return; }
    }
    setSaving(true);
    setError('');
    try {
      const token = (await getToken())!;
      if (editing) {
        await apiFetch(`/loans/${editing.id}`, token, { method: 'PUT', body: JSON.stringify({ name: name.trim(), note: note.trim() }) });
        onSaved(`Saved “${name.trim()}”`);
      } else {
        await apiFetch('/loans', token, {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(), loanType, lender: lender.trim(),
            principalAmount: parseFloat(principal), interestRate: parseFloat(rate) || 0,
            tenure: parseInt(tenure, 10), emiDay: parseInt(emiDay, 10),
            startDate: new Date(startDate).toISOString(),
            ...(note.trim() && { note: note.trim() }),
          }),
        });
        onSaved(`Added “${name.trim()}”`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={editing ? 'Edit loan' : 'Add loan'} subtitle={editing ? 'Only the name and note can be changed after a loan is created.' : undefined} onClose={onClose} wide dirty={dirty && !saving}>
      <form onSubmit={submit} className="space-y-4">
        <div role="group" aria-label="Loan type">
          <span className={labelCls}>Loan type</span>
          <Chips
            options={(Object.keys(LOAN_META) as LoanType[]).map(k => ({ value: k, label: `${LOAN_META[k].icon} ${LOAN_META[k].label}` }))}
            value={loanType} onChange={setLoanType} disabled={!!editing}
          />
        </div>
        <Field label="Loan name">
          <input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. SBI Home Loan, HDFC Car" maxLength={120} />
        </Field>
        <Field label="Lender / bank">
          <input className={inputCls} value={lender} onChange={e => setLender(e.target.value)} placeholder="e.g. SBI, HDFC, Bajaj" disabled={!!editing} />
        </Field>
        {!editing && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Loan amount (₹)">
                <input type="number" min="1" step="1" {...amountInputProps} className={inputCls} value={principal} onChange={e => setPrincipal(e.target.value)} placeholder="0" />
              </Field>
              <Field label="Interest (% / yr)">
                <input type="number" min="0" step="0.01" {...amountInputProps} className={inputCls} value={rate} onChange={e => setRate(e.target.value)} placeholder="8.5" />
              </Field>
              <Field label="Tenure (months)">
                <input type="number" min="1" step="1" inputMode="numeric" className={inputCls} value={tenure} onChange={e => setTenure(e.target.value)} placeholder="180" />
              </Field>
            </div>
            {emiPreview !== null && (
              <div className="rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 p-3 text-center">
                <p className="text-xs text-indigo-600 dark:text-indigo-300 font-semibold">Estimated monthly EMI</p>
                <p className="text-xl font-extrabold text-indigo-700 dark:text-indigo-200">{formatINR(emiPreview)}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="EMI due day (1–28)">
                <input type="number" min="1" max="28" inputMode="numeric" className={inputCls} value={emiDay} onChange={e => setEmiDay(e.target.value)} />
              </Field>
              <Field label="Start / disbursement date">
                <input type="date" className={inputCls} value={startDate} onChange={e => setStartDate(e.target.value)} />
              </Field>
            </div>
          </>
        )}
        <Field label={<>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></>}>
          <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={500} />
        </Field>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Saving…' : editing ? 'Save' : 'Add loan'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
