// Shapes for the bank-statement import (backend/api/src/import).

// A row the server read from the statement (POST /import/statement/parse).
export interface ParsedRow {
  date: string; // YYYY-MM-DD
  merchant: string;
  amount: number;
  type: 'DEBIT' | 'CREDIT';
  categoryId?: string;
  description?: string;
  upiRef?: string;
  balance?: number;
}

// A row sent to POST /import/statement/commit.
export interface CommitRow {
  amount: number;
  merchant: string;
  type: 'DEBIT' | 'CREDIT';
  date: string;
  categoryId?: string;
  description?: string;
  upiRef?: string;
}

// A row the server didn't import, with why and what it matched.
export interface SkippedRow {
  transaction: CommitRow;
  reason: 'same-ref' | 'same-entry' | 'repeat-in-file';
  existing: {
    id: string;
    merchant: string;
    amount: number;
    date: string;
    type: string;
    source: string;
  } | null;
}

export interface CommitResult {
  message: string;
  imported: number;
  skipped: number;
  failed: number;
  total?: number;
  skippedRows?: SkippedRow[];
}

export interface Category { id: string; name: string; icon: string }

export function inr(n: number) {
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function dayLabel(d: string) {
  // YYYY-MM-DD → local date (avoid the UTC shift of new Date('2026-06-14')).
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  const date = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(d);
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
