// Pure helpers for the Transactions page: turning the filter chips into the
// GET /transactions query string, period → date range, and day grouping.
import { customRange } from '@income/core/txView';

export { customLabel } from '@income/core/txView';

export type TxSource = '' | 'SMS' | 'MANUAL' | 'STATEMENT';
export type TxPeriod = 'all' | 'month' | 'last-month' | '3m' | 'year' | 'custom';
export type TxSort = 'newest' | 'oldest' | 'biggest' | 'smallest';

export interface TxFilters {
  search: string;
  type: string;
  categoryId: string;
  source: TxSource;
  bankId: string;      // '' = any bank, 'none' = no bank, else a bank id
  period: TxPeriod;
  // With period 'custom': picked days as YYYY-MM-DD. Only `from` set = that one day.
  from: string;
  to: string;
  sort: TxSort;
}

export const DEFAULT_FILTERS: TxFilters = {
  search: '', type: '', categoryId: '', source: '', bankId: '', period: 'all', from: '', to: '', sort: 'newest',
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

// The range the filters ask for: a picked date, a preset period, or none.
export function filterRange(f: Pick<TxFilters, 'period' | 'from' | 'to'>, now = new Date()) {
  return f.period === 'custom' ? customRange(f.from, f.to) : periodRange(f.period, now);
}

export function buildTxQuery(f: TxFilters, page: number, limit = 20, now = new Date()): string {
  const { sortBy, sortOrder } = SORT_PARAMS[f.sort];
  const range = filterRange(f, now);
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

// ── Filters ↔ URL ──────────────────────────────────────────────────────────
// The Transactions page keeps its filters in the query string so a refresh,
// Back from a transaction, or a link from another page (e.g. the Dashboard)
// shows the same list. Contract (other pages link to it — keep it stable):
//   /transactions?type=DEBIT|CREDIT|REFUND|INVESTMENT&categoryId=<id>
//     &source=SMS|MANUAL|STATEMENT&bankId=<id|none>
//     &period=all|month|last-month|3m|year|custom&from=YYYY-MM-DD&to=YYYY-MM-DD
//     &sort=newest|oldest|biggest|smallest&q=<search>
// Defaults are left out. Other params (e.g. ?add=income) are kept untouched.

const TX_TYPES = ['DEBIT', 'CREDIT', 'REFUND', 'INVESTMENT'];
const SOURCES: TxSource[] = ['SMS', 'MANUAL', 'STATEMENT'];
const PERIODS: TxPeriod[] = ['all', 'month', 'last-month', '3m', 'year', 'custom'];
const SORTS: TxSort[] = ['newest', 'oldest', 'biggest', 'smallest'];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The filter keys this page owns in the URL. */
export const FILTER_PARAM_KEYS = ['type', 'categoryId', 'source', 'bankId', 'period', 'from', 'to', 'sort', 'q'] as const;

type ParamSource = { get(key: string): string | null };

export function filtersFromParams(params: ParamSource): TxFilters {
  const get = (k: string) => params.get(k)?.trim() ?? '';
  const type = get('type').toUpperCase();
  const source = get('source').toUpperCase() as TxSource;
  const period = get('period') as TxPeriod;
  const sort = get('sort') as TxSort;
  const from = ISO_DAY.test(get('from')) ? get('from') : '';
  const to = ISO_DAY.test(get('to')) ? get('to') : '';
  let p: TxPeriod = PERIODS.includes(period) ? period : 'all';
  // A date without a period still means "those days".
  if (!params.get('period') && from) p = 'custom';
  return {
    ...DEFAULT_FILTERS,
    search: get('q'),
    type: TX_TYPES.includes(type) ? type : '',
    categoryId: get('categoryId'),
    source: SOURCES.includes(source) ? source : '',
    bankId: get('bankId'),
    period: p === 'custom' && !from ? 'all' : p,
    from: p === 'custom' ? from : '',
    to: p === 'custom' && from ? to : '',
    sort: SORTS.includes(sort) ? sort : 'newest',
  };
}

/** Writes the filters into `base` (other params kept); defaults are omitted. */
export function filtersToParams(f: TxFilters, base?: ParamSource & { toString(): string }): URLSearchParams {
  const p = new URLSearchParams(base ? base.toString() : '');
  for (const k of FILTER_PARAM_KEYS) p.delete(k);
  if (f.type) p.set('type', f.type);
  if (f.categoryId) p.set('categoryId', f.categoryId);
  if (f.source) p.set('source', f.source);
  if (f.bankId) p.set('bankId', f.bankId);
  if (f.period !== 'all') p.set('period', f.period);
  if (f.period === 'custom' && f.from) {
    p.set('from', f.from);
    if (f.to) p.set('to', f.to);
  }
  if (f.sort !== 'newest') p.set('sort', f.sort);
  if (f.search.trim()) p.set('q', f.search.trim());
  return p;
}
