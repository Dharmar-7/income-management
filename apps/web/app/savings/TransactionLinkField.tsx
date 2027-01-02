'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import TransactionPicker, { type PickerTx } from '@/components/TransactionPicker';
import { formatINR, labelCls } from '@/components/ui';

// A form field for linking a bank transaction (the debit that funded an
// investment / wallet top-up). Shows a "pick" button, or the linked
// transaction as a removable chip. Mirrors the mobile TransactionLinkField.
export default function TransactionLinkField({
  label, value, onChange, suggestAmount, pickerTitle, pickerSubtitle, helpText,
}: {
  label: string;
  value: PickerTx | null;
  onChange: (tx: PickerTx | null) => void;
  suggestAmount?: number;
  pickerTitle?: string;
  pickerSubtitle?: string;
  helpText?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div role="group" aria-label={label}>
      <span className={labelCls}>{label}</span>
      {value ? (
        <div className="flex items-center gap-3 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/10 px-3 py-2">
          <span aria-hidden>🔗</span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{value.merchant}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {formatINR(value.amount)} · {new Date(value.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}
            </p>
          </div>
          <button type="button" onClick={() => onChange(null)} aria-label="Remove linked transaction" className="text-gray-400 hover:text-rose-500">
            ✕
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full flex items-center justify-between rounded-xl border border-dashed border-gray-300 dark:border-gray-600 px-4 py-2.5 text-sm text-indigo-600 dark:text-indigo-300 hover:bg-gray-50 dark:hover:bg-gray-700"
        >
          ＋ Pick a transaction <span aria-hidden>▸</span>
        </button>
      )}
      {helpText && <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">{helpText}</p>}

      {/* Portalled out of the surrounding <form>: the picker's rows are plain
          <button>s, which would otherwise submit the form when clicked. */}
      {open && createPortal(
        <TransactionPicker
          type="DEBIT"
          suggestAmount={suggestAmount}
          title={pickerTitle}
          subtitle={pickerSubtitle}
          onClose={() => setOpen(false)}
          onPick={tx => { setOpen(false); if (tx) onChange(tx); }}
        />,
        document.body,
      )}
    </div>
  );
}
