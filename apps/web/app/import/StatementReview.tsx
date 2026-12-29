'use client';

import { useState } from 'react';
import { cardCls, ghostBtn, primaryBtn } from '@/components/ui';
import BankChips from './BankChips';
import BankAskDialog from '@/components/BankAskDialog';
import { type Category, type CommitRow, type ParsedRow, dayLabel, inr } from './statementTypes';

// Review step, like the phone's StatementReviewSheet: untick wrong rows, flip
// income/expense, pick a category, choose one bank for the batch, then import.
// Mount with a fresh `key` for each parse so the edit state starts clean.

interface EditRow extends ParsedRow { include: boolean }

export default function StatementReview({ rows, categories, committing, error, onCancel, onConfirm }: {
  rows: ParsedRow[];
  categories: Category[];
  committing: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (rows: CommitRow[], bankId: string | null) => void;
}) {
  const [items, setItems] = useState<EditRow[]>(() => rows.map(r => ({ ...r, include: true })));
  const [expanded, setExpanded] = useState<number | null>(null);
  const [bankId, setBankId] = useState<string | null>(null);
  const [askBank, setAskBank] = useState(false); // "Which bank?" when importing with none picked

  const catById = (id?: string) => categories.find(c => c.id === id);
  const selectedCount = items.filter(i => i.include).length;
  const allSelected = items.length > 0 && selectedCount === items.length;

  function patch(idx: number, p: Partial<EditRow>) {
    setItems(prev => prev.map((it, i) => (i === idx ? { ...it, ...p } : it)));
  }

  // bank: the one just clicked in "Which bank?"; skipAsk: "Save without a bank".
  function commit(bank?: string, skipAsk = false) {
    const chosen: CommitRow[] = items
      .filter(i => i.include)
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      .map(({ include, balance, ...r }) => r);
    if (chosen.length === 0) return;
    const chosenBank = bank ?? bankId;
    // A whole statement without a bank is painful to fix row by row — ask first.
    if (!chosenBank && !skipAsk) { setAskBank(true); return; }
    onConfirm(chosen, chosenBank);
  }

  return (
    <section aria-label="Review transactions" className="space-y-4">
      {askBank && (
        <BankAskDialog
          count={selectedCount}
          onPick={id => { setAskBank(false); setBankId(id); commit(id); }}
          onSkip={() => { setAskBank(false); commit(undefined, true); }}
          onCancel={() => setAskBank(false)}
        />
      )}
      <div>
        <h3 className="text-lg font-bold text-gray-900 dark:text-white">
          Review {items.length} transaction{items.length === 1 ? '' : 's'}
        </h3>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Untick wrong rows and fix categories, then import. Nothing is saved until you do.
        </p>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">Bank for this import</p>
        <BankChips value={bankId} onChange={setBankId} disabled={committing} />
      </div>

      <label className="flex items-center gap-2 text-sm font-semibold text-gray-600 dark:text-gray-300 cursor-pointer w-fit">
        <input
          type="checkbox"
          className="h-4 w-4 accent-violet-600"
          checked={allSelected}
          disabled={committing}
          onChange={() => setItems(prev => prev.map(it => ({ ...it, include: !allSelected })))}
        />
        {allSelected ? 'Deselect all' : 'Select all'}
      </label>

      <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
        {items.map((it, idx) => {
          const cat = catById(it.categoryId);
          const isCredit = it.type === 'CREDIT';
          return (
            <li
              key={idx}
              data-testid="review-row"
              className={`${cardCls} p-3 ${it.include ? '' : 'opacity-50'}`}
            >
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-violet-600 shrink-0"
                  aria-label={`Include ${it.merchant}`}
                  checked={it.include}
                  disabled={committing}
                  onChange={() => patch(idx, { include: !it.include })}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900 dark:text-white truncate">{it.merchant}</p>
                  <p className="text-xs text-gray-400">{dayLabel(it.date)}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={`text-sm font-extrabold ${isCredit ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {isCredit ? '+' : '−'}{inr(it.amount)}
                  </span>
                  <button
                    type="button"
                    disabled={committing}
                    aria-label={`Switch ${it.merchant} to ${isCredit ? 'expense' : 'income'}`}
                    onClick={() => patch(idx, { type: isCredit ? 'DEBIT' : 'CREDIT' })}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${isCredit
                      ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                      : 'border-rose-500 text-rose-600 dark:text-rose-400'}`}
                  >
                    {isCredit ? 'Income ⇄' : 'Expense ⇄'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={committing}
                aria-expanded={expanded === idx}
                onClick={() => setExpanded(expanded === idx ? null : idx)}
                className="mt-2 ml-7 rounded-full border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 px-3 py-1 text-xs font-semibold text-gray-600 dark:text-gray-300"
              >
                {cat ? `${cat.icon} ${cat.name}` : '📦 Uncategorized'} ▾
              </button>

              {expanded === idx && (
                <div className="mt-2 ml-7 flex flex-wrap gap-1.5" role="group" aria-label={`Category for ${it.merchant}`}>
                  {categories.length === 0 && (
                    <p className="text-xs text-gray-400">Loading categories…</p>
                  )}
                  {categories.map(ct => {
                    const on = it.categoryId === ct.id;
                    return (
                      <button
                        key={ct.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => { patch(idx, { categoryId: ct.id }); setExpanded(null); }}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${on
                          ? 'border-violet-600 bg-violet-600 text-white'
                          : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                      >
                        {ct.icon} {ct.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {error && <p role="alert" className="text-sm text-center text-rose-600 dark:text-rose-400">{error}</p>}

      <div className="flex gap-3">
        <button type="button" onClick={onCancel} disabled={committing} className={`flex-1 ${ghostBtn}`}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => commit()}
          disabled={committing || selectedCount === 0}
          className={`flex-[2] ${primaryBtn} py-3`}
        >
          {committing ? 'Importing…' : `Import ${selectedCount} transaction${selectedCount === 1 ? '' : 's'}`}
        </button>
      </div>
    </section>
  );
}
