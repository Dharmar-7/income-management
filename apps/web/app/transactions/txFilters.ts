// Pure helpers for the Transactions page: turning the filter chips into the
// GET /transactions query string, period → date range, and day grouping.

export type TxSource = '' | 'SMS' | 'MANUAL' | 'STATEMENT';
export type TxPeriod = 'all' | 'month' | 'last-month' | '3m' | 'year';
export type TxSort = 'newest' | 'oldest' | 'biggest' | 'smallest';

export interface TxFilters {
  search: string;
  type: string;
  categoryId: string;
  source: TxSource;
  bankId: string;      // '' = any bank, 'none' = no bank, else a bank id
  period: TxPeriod;
  sort: TxSort;
}

export const DEFAULT_FILTERS: TxFilters = {
  search: '', type: '', categoryId: '', source: '', bankId: '', period: 'all', sort: 'newest',
};

export const SORT_PARAMS: Record<TxSort, { sortBy: 'date' | 'amount'; sortOrder: 'asc' | 'desc' }> = {
  newest: { sortBy: 'date', sortOrder: 'desc' },
  oldest: { sortBy: 'date', sortOrder: 'asc' },
  biggest: { sortBy: 'amount', sortOrder: 'desc' },
  smallest: { sortBy: 'amount', sortOrder: 'asc' },
};

// The period as a local-time range: from the start of its first day to the
// end of its last day (inclusive). 'all' has no range.
export function periodRange(period: TxPeriod, now = new Date()): { from: Date; to: Date } | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  const start = (yy: number, mm: number) => new Date(yy, mm, 1, 0, 0, 0, 0);
  const endOfMonth = (yy: number, mm: number) => new Date(yy, mm + 1, 0, 23, 59, 59, 999);
  switch (period) {
    case 'month': return { from: start(y, m), to: endOfMonth(y, m) };
    case 'last-month': return { from: start(y, m - 1), to: endOfMonth(y, m - 1) };
    case '3m': return { from: start(y, m - 2), to: endOfMonth(y, m) };
    case 'year': return { from: start(y, 0), to: endOfMonth(y, 11) };
    default: return null;
  }
}

export function buildTxQuery(f: TxFilters, page: number, limit = 20, now = new Date()): string {
  const { sortBy, sortOrder } = SORT_PARAMS[f.sort];
  const range = periodRange(f.period, now);
  const p = new URLSearchParams({ page: String(page), limit: String(limit), sortBy, sortOrder });
  if (f.search) p.set('search', f.search);
  if (f.type) p.set('type', f.type);
  if (f.categoryId) p.set('categoryId', f.categoryId);
  if (f.source) p.set('source', f.source);
  if (f.bankId) p.set('bankId', f.bankId);
  if (range) {
    p.set('dateFrom', range.from.toISOString());
    p.set('dateTo', range.to.toISOString());
  }
  // Per-type sums for the "Spent · Received" line — only the first page asks.
  if (page === 1) p.set('totals', '1');
  return p.toString();
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

// "Today", "Yesterday", "Tue, 22 Dec" (with the year when it isn't this year).
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (dayKey(d) === dayKey(now)) return 'Today';
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(d) === dayKey(y)) return 'Yesterday';
  return d.toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

// Consecutive rows on the same local day share one header.
export function groupByDay<T extends { date: string }>(rows: T[], now = new Date()): { key: string; label: string; rows: T[] }[] {
  const out: { key: string; label: string; rows: T[] }[] = [];
  for (const r of rows) {
    const key = dayKey(new Date(r.date));
    const last = out[out.length - 1];
    if (last && last.key === key) last.rows.push(r);
    else out.push({ key, label: dayLabel(r.date, now), rows: [r] });
  }
  return out;
}
