'use client';

import { useState } from 'react';
import { primaryBtn } from '@/components/ui';
import { type SkippedRow, dayLabel, inr } from './statementTypes';

// Web version of the phone's SkippedStatementRows: every row that "existed",
// with why, so the user can tick the ones that are really new and add them
// anyway (commit with force). Nothing is pre-ticked: the safe default is that
// a skipped row really is a duplicate. Remount with a new `key` to clear ticks.

const SOURCE_LABEL: Record<string, string> = {
  SMS: 'from SMS',
  MANUAL: 'added by hand',
  STATEMENT: 'from a statement',
  TAKEOUT: 'from Google Pay',
  GMAIL: 'from Gmail',
};

const shortDay = dayLabel; // YYYY-MM-DD (statement rows) or a full ISO time (saved rows)

export function reasonText(r: SkippedRow): string {
  const src = r.existing ? SOURCE_LABEL[r.existing.source] ?? '' : '';
  switch (r.reason) {
    case 'same-ref':
      return `Same reference no. as "${r.existing?.merchant}" on ${r.existing ? shortDay(r.existing.date) : '—'} ${src}`.trim();
    case 'same-entry':
      return `Same name, amount and date as a transaction already saved ${src}`.trim();
    case 'repeat-in-file':
      return 'Appears more than once in this statement';
  }
}

export default function SkippedRows({ rows, adding, onAdd }: {
  rows: SkippedRow[];
  adding: boolean;
  onAdd: (rows: SkippedRow[]) => void;
}) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  if (rows.length === 0) return null;

  const toggle = (i: number) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    return next;
  });
  const allPicked = picked.size === rows.length;

  return (
    <section aria-label="Not imported" className="space-y-2">
      <div className="flex items-center">
        <h4 className="flex-1 text-sm font-bold text-gray-900 dark:text-white">Not imported ({rows.length})</h4>
        <button
          type="button"
          onClick={() => setPicked(allPicked ? new Set() : new Set(rows.map((_, i) => i)))}
          className="text-sm font-semibold text-violet-600 dark:text-violet-300"
        >
          {allPicked ? 'Clear' : 'Select all'}
        </button>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
        These looked like transactions you already have. Check each one; if it&apos;s really a separate payment, tick it and add it.
      </p>

      <ul className="space-y-1.5">
        {rows.map((r, i) => {
          const on = picked.has(i);
          const t = r.transaction;
          return (
            <li key={i}>
              <label
                data-testid="skipped-row"
                className={`flex items-start gap-3 rounded-xl border p-2.5 cursor-pointer ${on
                  ? 'border-violet-500 bg-violet-50 dark:bg-violet-500/10'
                  : 'border-gray-200 dark:border-gray-600'}`}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-violet-600"
                  aria-label={`Add ${t.merchant} anyway`}
                  checked={on}
                  onChange={() => toggle(i)}
                />
                <span className="flex-1 min-w-0">
                  <span className="flex gap-2">
                    <span className="flex-1 truncate text-sm font-semibold text-gray-900 dark:text-white">{t.merchant}</span>
                    <span className={`text-sm font-bold ${t.type === 'CREDIT' ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-900 dark:text-white'}`}>
                      {t.type === 'CREDIT' ? '+' : '-'}{inr(t.amount)}
                    </span>
                  </span>
                  <span className="block text-xs text-gray-400">{shortDay(t.date)}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">⚠️ {reasonText(r)}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={() => onAdd(rows.filter((_, i) => picked.has(i)))}
        disabled={picked.size === 0 || adding}
        className={`w-full ${primaryBtn}`}
      >
        {adding ? 'Adding…' : picked.size === 0 ? 'Tick rows to add them' : `Add ${picked.size} selected anyway`}
      </button>
    </section>
  );
}
