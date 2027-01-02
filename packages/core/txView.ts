// Pure helpers for the Transactions list (phone + website): period ranges,
// day grouping, labels and the filter → query-string mapping. No React, no I/O.

export type TxType = 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT' | 'TRANSFER';
export type TxSource = '' | 'SMS' | 'MANUAL' | 'STATEMENT';
export type Period = 'all' | 'this-month' | 'last-month' | 'last-3' | 'this-year' | 'custom';
export type SortKey = 'newest' | 'oldest' | 'biggest' | 'smallest';

export interface TxFilters {
  search: string;
  type: '' | TxType;
  source: TxSource;
  period: Period;
  /** With period 'custom': picked days, 'YYYY-MM-DD'. Only `from` set = just that day. */
  from?: string;
  to?: string;
  categoryId: string;   // '' = any
  bankId: string;       // '' = any, 'none' = no bank
  sort: SortKey;
}

export const DEFAULT_FILTERS: TxFilters = {
  search: '', type: '', source: '', period: 'all', categoryId: '', bankId: '', sort: 'newest',
};

export const PERIOD_LABEL: Record<Period, string> = {
  all: 'All time',
  'this-month': 'This month',
  'last-month': 'Last month',
  'last-3': 'Last 3 months',
  'this-year': 'This year',
  custom: '📅 Pick date',
};

export const SORT_LABEL: Record<SortKey, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  biggest: 'Biggest first',
  smallest: 'Smallest first',
};

export const TYPE_LABEL: Record<TxType, string> = {
  DEBIT: 'Expenses', CREDIT: 'Income', REFUND: 'Refunds', INVESTMENT: 'Investments', TRANSFER: 'Transfers',
};

export const SOURCE_LABEL: Record<Exclude<TxSource, ''>, string> = {
  SMS: '📩 SMS', MANUAL: '✍️ Manual', STATEMENT: '📄 Statement',
};

/** Local-time [from, to] for a period; null for "all time". `to` is the last millisecond of the range. */
export function periodRange(period: Period, now: Date = new Date()): { from: Date; to: Date } | null {
  const y = now.getFullYear();
  const m = now.getMonth();
  const endOfMonth = (yy: number, mm: number) => new Date(yy, mm + 1, 1, 0, 0, 0, -1);
  switch (period) {
    case 'this-month': return { from: new Date(y, m, 1), to: endOfMonth(y, m) };
    case 'last-month': return { from: new Date(y, m - 1, 1), to: endOfMonth(y, m - 1) };
    case 'last-3': return { from: new Date(y, m - 2, 1), to: endOfMonth(y, m) };
    case 'this-year': return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1, 0, 0, 0, -1) };
    default: return null;
  }
}

// 'YYYY-MM-DD' → the start (or last millisecond) of that local day; null if not a real date.
function localDay(ymd: string, end: boolean): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  if (d.getMonth() !== +m[2] - 1) return null; // 2027-02-31 and friends
  return end ? new Date(+m[1], +m[2] - 1, +m[3] + 1, 0, 0, 0, -1) : d;
}

/** Picked days → a local range. One day (or only `to`) = that whole day; reversed days are swapped. */
export function customRange(from = '', to = ''): { from: Date; to: Date } | null {
  const a = from || to;
  const b = to || from;
  if (!a) return null;
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const start = localDay(lo, false);
  const end = localDay(hi, true);
  return start && end ? { from: start, to: end } : null;
}

/** The range the filters ask for: picked dates, a preset period, or none. */
export function filterRange(f: Pick<TxFilters, 'period' | 'from' | 'to'>, now: Date = new Date()) {
  return f.period === 'custom' ? customRange(f.from, f.to) : periodRange(f.period, now);
}

/** "📅 5 Jan 2027" · "📅 1 Jan – 5 Jan 2027" · "📅 28 Dec 2026 – 3 Jan 2027". */
export function customLabel(from = '', to = ''): string {
  const r = customRange(from, to);
  if (!r) return PERIOD_LABEL.custom;
  const fmt = (d: Date, year: boolean) =>
    d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' as const } : {}) });
  if (dayKey(r.from) === dayKey(r.to)) return `📅 ${fmt(r.from, true)}`;
  return `📅 ${fmt(r.from, r.from.getFullYear() !== r.to.getFullYear())} – ${fmt(r.to, true)}`;
}

/** What to call the filters' date range ("This month", "📅 5 Jan 2027", …). */
export function periodLabel(f: Pick<TxFilters, 'period' | 'from' | 'to'>): string {
  return f.period === 'custom' ? customLabel(f.from, f.to) : PERIOD_LABEL[f.period];
}

/** How many filters differ from the defaults (search and sort excluded — they're shown elsewhere). */
export function activeFilterCount(f: TxFilters): number {
  return [f.type, f.source, f.categoryId, f.bankId].filter(Boolean).length + (f.period !== 'all' ? 1 : 0);
}

/** Query params for GET /transactions (without page). */
export function filterParams(f: TxFilters, now: Date = new Date()): Record<string, string> {
  const p: Record<string, string> = {
    sortBy: f.sort === 'biggest' || f.sort === 'smallest' ? 'amount' : 'date',
    sortOrder: f.sort === 'newest' || f.sort === 'biggest' ? 'desc' : 'asc',
  };
  const q = f.search.trim();
  if (q) p.search = q;
  if (f.type) p.type = f.type;
  if (f.source) p.source = f.source;
  if (f.categoryId) p.categoryId = f.categoryId;
  if (f.bankId) p.bankId = f.bankId;
  const r = filterRange(f, now);
  if (r) { p.dateFrom = r.from.toISOString(); p.dateTo = r.to.toISOString(); }
  return p;
}

/** Local calendar-day key, e.g. "2026-12-28". */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Today" · "Yesterday" · "Mon, 22 Dec" · "Mon, 22 Dec 2025" (other years). */
export function dayLabel(d: Date, now: Date = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const that = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((today.getTime() - that.getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-IN', opts);
}

/** Signed effect of a transaction on your money: income/refunds +, spending/investing −, transfers 0. */
export function signedAmount(t: { type: string; amount: number }): number {
  if (t.type === 'CREDIT' || t.type === 'REFUND') return t.amount;
  if (t.type === 'DEBIT' || t.type === 'INVESTMENT') return -t.amount;
  return 0;
}

export interface DaySection<T> { key: string; title: string; net: number; data: T[] }

/** Group rows (already in display order) into consecutive day sections with each day's net. */
export function groupByDay<T extends { date: string; type: string; amount: number }>(
  rows: T[], now: Date = new Date(),
): DaySection<T>[] {
  const out: DaySection<T>[] = [];
  for (const r of rows) {
    const d = new Date(r.date);
    const key = dayKey(d);
    let s = out[out.length - 1];
    if (!s || s.key !== key) {
      s = { key, title: dayLabel(d, now), net: 0, data: [] };
      out.push(s);
    }
    s.data.push(r);
    s.net += signedAmount(r);
  }
  for (const s of out) s.net = Math.round(s.net * 100) / 100;
  return out;
}

export interface TypeTotal { amount: number; count: number }

/** "Spent / Received" summary from the API's per-type totals. */
export function summarize(totals: Partial<Record<string, TypeTotal>> | undefined) {
  const t = totals ?? {};
  const amt = (k: string) => t[k]?.amount ?? 0;
  const cnt = (k: string) => t[k]?.count ?? 0;
  return {
    spent: amt('DEBIT'),
    received: amt('CREDIT') + amt('REFUND'),
    invested: amt('INVESTMENT'),
    count: Object.values(t).reduce((n, v) => n + (v?.count ?? 0), 0),
    hasSpent: cnt('DEBIT') > 0,
    hasReceived: cnt('CREDIT') + cnt('REFUND') > 0,
  };
}
