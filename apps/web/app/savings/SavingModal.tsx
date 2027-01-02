'use client';

import { useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import type { PickerTx } from '@/components/TransactionPicker';
import { Modal, SlowSaveHint, amountInputProps, formatINR, todayISO, inputCls, labelCls, primaryBtn, ghostBtn } from '@/components/ui';
import TransactionLinkField from './TransactionLinkField';
import { SAVING_TYPE_OPTIONS, sipLabel, type Platform, type Saving, type SavingType } from './savingsTypes';

const chip = (active: boolean) =>
  `flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
    active
      ? 'bg-violet-600 text-white border-violet-600'
      : 'bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-violet-300 hover:text-violet-600'
  }`;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Add a new investment, or (with `editing`) fully edit an existing one:
// name, type, invested, charges, current value, monthly SIP, dates, platform
// and note. Mirrors the mobile AddSavingSheet.
export default function SavingModal({ platforms, editing, onClose, onSuccess }: {
  platforms: Platform[];
  editing?: Saving | null;
  onClose: () => void;
  onSuccess: (linkedTx: boolean) => void;
}) {
  const { getToken } = useAuth();
  const toast = useToast();
  const isEdit = !!editing;
  const [savingType, setSavingType] = useState<SavingType>(editing?.type ?? 'MUTUAL_FUNDS');
  const [name, setName] = useState(editing?.name ?? '');
  const [investedAmount, setInvestedAmount] = useState(editing ? String(editing.investedAmount) : '');
  const [charges, setCharges] = useState(editing ? String(editing.charges) : '0');
  const [currentValue, setCurrentValue] = useState(editing ? String(editing.currentValue) : '');
  const [sipAmount, setSipAmount] = useState(editing?.sipAmount ? String(editing.sipAmount) : '');
  const [startDate, setStartDate] = useState(editing ? todayISO(new Date(editing.startDate)) : todayISO());
  const [maturityDate, setMaturityDate] = useState(editing?.maturityDate ? todayISO(new Date(editing.maturityDate)) : '');
  const [platformId, setPlatformId] = useState(editing?.platform?.id ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [linkedTx, setLinkedTx] = useState<PickerTx | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const snapshot = JSON.stringify([savingType, name, investedAmount, charges, currentValue, sipAmount, startDate, maturityDate, platformId, note, linkedTx?.id ?? '']);
  const [initial] = useState(snapshot);

  // A bank link only applies to a brand-new standalone investment (money straight
  // from the bank). Wallet-funded buys draw down the platform balance instead.
  const showLinkField = !isEdit && !platformId;

  // New investment: current value follows invested + charges on every keystroke
  // until the user types their own current value (then it's theirs).
  const [cvTouched, setCvTouched] = useState(isEdit);
  function autoFill(investedStr: string, chargesStr: string) {
    if (cvTouched) return;
    const invested = parseFloat(investedStr) || 0;
    const ch = parseFloat(chargesStr) || 0;
    setCurrentValue(invested > 0 ? String(Math.round((invested + ch) * 100) / 100) : '');
  }
  function handleInvestedChange(v: string) {
    setInvestedAmount(v);
    autoFill(v, charges);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !investedAmount || !startDate) {
      setError('Name, invested amount and start date are required.');
      return;
    }
    const invested = parseFloat(investedAmount);
    if (isNaN(invested) || invested <= 0) {
      setError('Enter an invested amount greater than zero.');
      return;
    }
    const ch = charges ? parseFloat(charges) : 0;
    const cv = currentValue ? parseFloat(currentValue) : undefined;
    const sip = sipAmount ? parseFloat(sipAmount) : undefined;
    if (isNaN(ch) || ch < 0 || (cv !== undefined && (isNaN(cv) || cv < 0))) {
      setError('Charges and current value can’t be negative.');
      return;
    }
    if (sip !== undefined && (isNaN(sip) || sip < 0)) {
      setError('Monthly amount can’t be negative.');
      return;
    }
    if (!DATE_RE.test(startDate) || (maturityDate && !DATE_RE.test(maturityDate))) {
      setError('Enter valid dates.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      if (isEdit && editing) {
        await apiFetch(`/savings/${editing.id}`, token!, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            type: savingType,
            investedAmount: invested,
            charges: ch,
            currentValue: cv, // blank → leave unchanged
            sipAmount: sip ?? 0, // 0 clears the SIP
            startDate,
            maturityDate: maturityDate || null, // null clears it
            platformId: platformId || null, // null → standalone
            note: note.trim() || null,
          }),
        });
        toast.show(`Saved "${name.trim()}"`, { type: 'success' });
      } else {
        await apiFetch('/savings', token!, {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            type: savingType,
            investedAmount: invested,
            charges: ch,
            currentValue: cv, // blank → backend defaults to invested
            sipAmount: sip || undefined,
            startDate,
            maturityDate: maturityDate || undefined,
            platformId: platformId || undefined,
            note: note.trim() || undefined,
            // Only for standalone (bank-funded) buys → reclassified to INVESTMENT.
            transactionId: platformId ? undefined : linkedTx?.id,
          }),
        });
        toast.show(
          linkedTx && !platformId
            ? `Added "${name.trim()}" and linked your bank debit — counted as an investment, not an expense.`
            : `Added "${name.trim()}"`,
          { type: 'success' },
        );
      }
      onSuccess(!isEdit && !platformId && !!linkedTx);
      onClose();
    } catch (err) {
      setError((err as Error)?.message ?? (isEdit ? 'Failed to save changes.' : 'Failed to add investment.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal title={isEdit ? `Edit ${editing!.name}` : 'Add Investment'} onClose={onClose} wide dirty={!loading && snapshot !== initial}>
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div role="group" aria-label="Type">
          <span className={labelCls}>Type</span>
          <div className="flex flex-wrap gap-2">
            {SAVING_TYPE_OPTIONS.map(opt => (
              <button key={opt.value} type="button" aria-pressed={savingType === opt.value} onClick={() => setSavingType(opt.value)} className={chip(savingType === opt.value)}>
                {opt.icon} {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="sv-name" className={labelCls}>Investment Name</label>
          <input id="sv-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Nifty 50 SIP, PPF, SGB 2025" maxLength={200} className={inputCls} />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="sv-invested" className={labelCls}>Invested (₹)</label>
            <input id="sv-invested" type="number" min="0" step="0.01" {...amountInputProps} placeholder="0.00" value={investedAmount} onChange={e => handleInvestedChange(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="sv-charges" className={labelCls}>Charges (₹)</label>
            <input id="sv-charges" type="number" min="0" step="0.01" {...amountInputProps} placeholder="0.00" value={charges} onChange={e => { setCharges(e.target.value); autoFill(investedAmount, e.target.value); }} className={inputCls} />
          </div>
          <div>
            <label htmlFor="sv-current" className={labelCls}>Current Value (₹)</label>
            <input id="sv-current" type="number" min="0" step="0.01" {...amountInputProps} placeholder="0.00" value={currentValue} onChange={e => { setCvTouched(true); setCurrentValue(e.target.value); }} className={inputCls} />
          </div>
        </div>

        <div>
          <label htmlFor="sv-sip" className={labelCls}>
            {sipLabel(savingType)} <span className="text-gray-300 dark:text-gray-500">(optional)</span>
          </label>
          <input id="sv-sip" type="number" min="0" step="0.01" {...amountInputProps} placeholder="e.g. 1000 — shows a + button to add each month" value={sipAmount} onChange={e => setSipAmount(e.target.value)} className={inputCls} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sv-start" className={labelCls}>Start Date</label>
            <input id="sv-start" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} max={todayISO()} className={inputCls} />
          </div>
          <div>
            <label htmlFor="sv-maturity" className={labelCls}>Maturity Date <span className="text-gray-300 dark:text-gray-500">(optional)</span></label>
            <input id="sv-maturity" type="date" value={maturityDate} onChange={e => setMaturityDate(e.target.value)} className={inputCls} />
          </div>
        </div>

        {platforms.length > 0 && (
          <div role="group" aria-label="Platform">
            <span className={labelCls}>
              Platform <span className="text-gray-300 dark:text-gray-600">(optional — deducts from platform balance)</span>
            </span>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={!platformId} onClick={() => setPlatformId('')} className={chip(!platformId)}>No platform</button>
              {platforms.map(p => (
                <button key={p.id} type="button" aria-pressed={platformId === p.id} onClick={() => setPlatformId(p.id)} className={chip(platformId === p.id)}>
                  {p.name} <span className="opacity-60">(bal {formatINR(p.balance)})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="sv-note" className={labelCls}>Note <span className="text-gray-300 dark:text-gray-500">(optional)</span></label>
          <input id="sv-note" value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Monthly ₹500 SIP" maxLength={300} className={inputCls} />
        </div>

        {showLinkField ? (
          <TransactionLinkField
            label="Link bank transaction (optional)"
            value={linkedTx}
            onChange={setLinkedTx}
            suggestAmount={parseFloat(investedAmount) || undefined}
            pickerTitle="Link the funding transaction"
            pickerSubtitle="The bank debit that paid for this investment"
            helpText="Pick the bank debit that funded this — it'll count as an investment, not an expense."
          />
        ) : !isEdit && platformId ? (
          <p className="text-xs text-gray-500 dark:text-gray-400 rounded-xl bg-gray-50 dark:bg-gray-700/50 px-3 py-2">
            💼 Funded from your wallet balance — no bank transaction needed. The wallet balance will drop by this amount.
          </p>
        ) : null}

        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}

        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>
            {loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Investment'}
          </button>
        </div>
        {loading && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
