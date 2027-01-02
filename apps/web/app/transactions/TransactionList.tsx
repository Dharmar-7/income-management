'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { useLocalPref } from '@/lib/localPref';
import { formatINR } from '@/components/ui';
import { usePendingDeletes, rememberListQuery } from './pendingDelete';
import { bankHex } from '@/app/import/BankChips';
import { CLEANUP_KEY, attentionCount, type CleanupResponse } from '@income/core/cleanup';
import { useLooksFine } from '@/app/cleanup/useLooksFine';
import AddTransactionModal from './AddTransactionModal';
import TransactionEditForm from './TransactionEditForm';
import BankManager, { type BankStat } from './BankManager';
import BankAskDialog from '@/components/BankAskDialog';
import {
  DEFAULT_FILTERS,
  buildTxQuery,
  filtersFromParams,
  filtersToParams,
  customLabel,
  groupByDay,
  type TxFilters,
  type TxPeriod,
  type TxSort,
  type TxSource,
} from './txFilters';
import { summarize, dayKey } from '@income/core/txView';

// Debounce hook — waits `delay` ms after the user stops typing before updating the value.
// Without this, every keystroke would trigger an API call (wasteful + flickery).
function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

interface Category {
  id: string;
  name: string;
  icon: string;
}

type TxType = 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT' | 'TRANSFER';

interface Transaction {
  id: string;
  merchant: string;
  amount: number;
  date: string;
  type: TxType;
  source: 'TAKEOUT' | 'GMAIL' | 'MANUAL' | 'SMS' | 'STATEMENT';
  description: string | null;
  category: Category | null;
  bank?: { id: string; name: string; color: string } | null;
}

interface TypeTotal { amount: number; count: number }

interface TransactionsResponse {
  data: Transaction[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    totals?: Partial<Record<TxType, TypeTotal>>;
  };
}

const PAGE_SIZE = 20;
const UNDO_MS = 6000;      // a deleted row is only removed on the server once Undo is gone
const BULK_UNDO_MS = 8000; // a little longer when many go at once
const BULK_CHUNK = 200;    // ids per bulk-delete request (server caps at 500)

const TYPE_CHIPS: [string, string][] = [
  ['', 'All'], ['DEBIT', '💸 Expenses'], ['CREDIT', '💰 Income'], ['REFUND', '↩️ Refunds'], ['INVESTMENT', '📊 Investments'],
];
const SOURCE_CHIPS: [TxSource, string][] = [
  ['', 'All sources'], ['SMS', '📩 SMS'], ['MANUAL', '✍️ Manual'], ['STATEMENT', '📄 Statement'],
];
const PERIOD_CHIPS: [TxPeriod, string][] = [
  ['all', 'All time'], ['month', 'This month'], ['last-month', 'Last month'], ['3m', 'Last 3 months'], ['year', 'This year'], ['custom', '📅 Pick date'],
];
const SORT_CHIPS: [TxSort, string][] = [
  ['newest', '🕐 Newest'], ['oldest', 'Oldest'], ['biggest', '📈 Biggest'], ['smallest', '📉 Smallest'],
];

const chipCls = (on: boolean) =>
  `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border transition-colors whitespace-nowrap ${
    on
      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold dark:bg-indigo-500/15 dark:text-indigo-200'
      : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
  }`;

function ChipRow<T extends string>({ label, options, value, onChange }: {
  label: string; options: [T, string][]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v || 'any'} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={chipCls(value === v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

// Small label over each group inside the Filters panel.
function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-1.5">{title}</p>
      {children}
    </div>
  );
}

// "Pick date": one day, or a From–To range (leave To empty for just one day).
function DatePick({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const today = dayKey(new Date());
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); })();
  const input = 'rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-1.5 text-sm text-gray-800 dark:text-gray-100';
  const oneDay = !to || to === from;
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3" data-testid="date-pick">
      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
        {oneDay ? 'Date' : 'From'}
        <input type="date" aria-label={oneDay ? 'Date' : 'From'} className={input} value={from} max={today}
          onChange={e => onChange(e.target.value, to)} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
        To <span className="font-normal">(optional)</span>
        <input type="date" aria-label="To" className={input} value={to} min={from || undefined} max={today}
          onChange={e => onChange(from, e.target.value)} />
      </label>
      <div className="flex gap-2 pb-0.5">
        <button type="button" className={chipCls(oneDay && from === today)} onClick={() => onChange(today, '')}>Today</button>
        <button type="button" className={chipCls(oneDay && from === yesterday)} onClick={() => onChange(yesterday, '')}>Yesterday</button>
        {to && (
          <button type="button" className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300" onClick={() => onChange(from, '')}>
            Just one day
          </button>
        )}
      </div>
    </div>
  );
}

const labelOf = <T extends string>(options: [T, string][], v: T) => options.find(([k]) => k === v)?.[1] ?? v;

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function bankLastLabel(iso: string | null | undefined) {
  if (!iso) return 'none yet';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

type SearchParamsRecord = Record<string, string | string[] | undefined>;

function toParams(rec?: SearchParamsRecord) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(rec ?? {})) {
    const one = Array.isArray(v) ? v[0] : v;
    if (one !== undefined) p.set(k, one);
  }
  return p;
}

// Keyboard shortcuts only fire when you're not typing somewhere or in a pop-up.
function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

export default function TransactionList({ initialAdd, initialSearch }: {
  initialAdd?: 'DEBIT' | 'CREDIT';
  /** The page's query string: filters from a link (see txFilters' URL contract). */
  initialSearch?: SearchParamsRecord;
}) {
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  // Filters start from the URL (?type=DEBIT&period=month…), so links from the
  // Dashboard, a refresh, or Back from a transaction show the same list.
  const [initialFilters] = useState(() => filtersFromParams(toParams(initialSearch)));
  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const search = useDebounce(searchInput, 300).trim();
  const [f, setF] = useState<Omit<TxFilters, 'search'>>(() => {
    const { search: _s, ...rest } = initialFilters; // eslint-disable-line @typescript-eslint/no-unused-vars
    return rest;
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(prev => ({ ...prev, [k]: v }));
  const filters: TxFilters = useMemo(() => ({ ...f, search }), [f, search]);
  // The Filters panel folds away (like the phone's Filters sheet) so the list
  // gets the page. Open/closed is remembered in this browser.
  const filtersOpenPref = useLocalPref<boolean>('velora-tx-filters-open', false, {
    parse: raw => raw === '1',
    serialize: v => (v ? '1' : '0'),
  });
  const filtersOpen = filtersOpenPref.value;

  // ?add=expense|income opens the Add form with that type picked (once).
  const [addType, setAddType] = useState<'DEBIT' | 'CREDIT' | null>(initialAdd ?? null);
  const [showAdd, setShowAdd] = useState(!!initialAdd);
  useEffect(() => {
    if (!initialAdd) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('add');
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    } catch { /* not in a browser */ }
  }, [initialAdd]);

  // Back/forward can restore this page with the props of its first visit;
  // the address bar is the truth, so re-read it once on mount.
  useEffect(() => {
    let fromUrl: TxFilters;
    try { fromUrl = filtersFromParams(new URLSearchParams(window.location.search)); } catch { return; }
    if (filtersToParams(fromUrl).toString() === filtersToParams(initialFilters).toString()) return;
    const { search: q, ...rest } = fromUrl;
    setF(rest);
    setSearchInput(q);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Filters → URL, replacing the history entry (no Back-button spam). Native
  // replaceState keeps Next's router in sync without a server round-trip.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const next = filtersToParams({ ...f, search }, url.searchParams);
      const qs = next.toString();
      rememberListQuery(filtersToParams({ ...f, search }).toString());
      if (qs === url.searchParams.toString()) return;
      window.history.replaceState(window.history.state, '', url.pathname + (qs ? `?${qs}` : ''));
    } catch { /* not in a browser */ }
  }, [f, search]);

  const [showBanks, setShowBanks] = useState(false);

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => apiFetch<Category[]>('/transactions/categories', (await getToken())!),
    staleTime: 10 * 60 * 1000,
  });

  const { data: banks } = useQuery<BankStat[]>({
    queryKey: ['banks'],
    queryFn: async () => apiFetch('/banks', (await getToken())!),
    staleTime: 60 * 1000,
  });

  // How many names look wrong — shown on the "Fix names" pill.
  const { data: cleanup } = useQuery({
    queryKey: CLEANUP_KEY,
    queryFn: async () => apiFetch<CleanupResponse>('/transactions/cleanup', (await getToken())!),
    staleTime: 5 * 60 * 1000,
  });
  // A bank that was deleted (here or on the phone) can't stay selected as a filter.
  useEffect(() => {
    if (f.bankId && f.bankId !== 'none' && banks && !banks.some(b => b.id === f.bankId)) {
      setF(prev => ({ ...prev, bankId: '' }));
    }
  }, [banks, f.bankId]);

  const { fine } = useLooksFine();
  const toFix = cleanup ? attentionCount(cleanup.groups, fine) : 0;

  // "This month" etc. are fixed when the filters are picked, and that date is part
  // of the cache key — so every "Load more" page uses the same range as page 1,
  // even if the list stays open across midnight at a month's end.
  const pinnedNow = useMemo(() => new Date(), [filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const {
    data, isLoading, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['transactions', 'list', filters, pinnedNow.toDateString()],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      apiFetch<TransactionsResponse>(`/transactions?${buildTxQuery(filters, pageParam, PAGE_SIZE, pinnedNow)}`, (await getToken())!),
    getNextPageParam: last => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
    placeholderData: keepPreviousData, // keep the old list on screen while a new filter loads
  });

  // Rows deleted but still inside their Undo window.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // …and ones deleted from the full transaction page, still inside their Undo.
  const pendingFromDetail = usePendingDeletes();
  const rows = useMemo(() => {
    // A row can shift onto the next page after a delete elsewhere; show it once.
    const seen = new Set<string>();
    return (data?.pages ?? []).flatMap(p => p.data)
      .filter(t => !hidden.has(t.id) && !pendingFromDetail.has(t.id) && (seen.has(t.id) ? false : (seen.add(t.id), true)));
  }, [data, hidden, pendingFromDetail]);
  const meta = data?.pages[0]?.meta;
  const total = meta?.total ?? 0;
  const byDate = f.sort === 'newest' || f.sort === 'oldest';
  const dayGroups = useMemo(() => (byDate ? groupByDay(rows) : []), [rows, byDate]);

  // Shortcuts: "/" jumps to search, "n" opens Add transaction.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setAddType(null);
        setShowAdd(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function refreshAfterChange() {
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }); // summary/charts include this tx
    queryClient.invalidateQueries({ queryKey: ['tx-history'] });
    queryClient.invalidateQueries({ queryKey: ['banks'] });
    queryClient.invalidateQueries({ queryKey: CLEANUP_KEY });
  }

  // ── delete with Undo: one row (🗑️) or many (Select) ─────────────────────
  // Rows vanish at once; the server delete is only sent when the Undo window
  // closes. Each delete is a batch with one timer, so one Undo brings back
  // everything that went together. Leaving the page sends pending deletes now.
  const pending = useRef(new Map<number, { timer: ReturnType<typeof setTimeout>; txs: Transaction[] }>());
  const batchSeq = useRef(0);
  const unhide = (ids: string[]) => setHidden(h => {
    const n = new Set(h);
    for (const id of ids) n.delete(id);
    return n;
  });

  const commitDelete = useCallback(async (key: number) => {
    const batch = pending.current.get(key);
    if (!batch) return; // undone, or already sent
    pending.current.delete(key);
    const ids = batch.txs.map(t => t.id);
    const gone = new Set<string>();
    try {
      const token = (await getToken())!;
      if (ids.length === 1) {
        await apiFetch(`/transactions/${ids[0]}`, token, { method: 'DELETE' });
        gone.add(ids[0]);
      } else {
        for (let i = 0; i < ids.length; i += BULK_CHUNK) {
          const chunk = ids.slice(i, i + BULK_CHUNK);
          await apiFetch('/transactions/bulk-delete', token, { method: 'POST', body: JSON.stringify({ ids: chunk }) });
          for (const id of chunk) gone.add(id);
        }
      }
    } catch {
      toast.show(ids.length === 1
        ? `Couldn’t delete “${batch.txs[0].merchant}”.`
        : `Couldn’t delete ${ids.length - gone.size} of those ${ids.length} transactions.`, { type: 'error' });
    } finally {
      // Drop what was deleted from the cached pages before un-hiding, so it
      // doesn't flash back while the refetch runs.
      if (gone.size) {
        queryClient.setQueriesData<InfiniteData<TransactionsResponse>>({ queryKey: ['transactions', 'list'] }, d => (d ? {
          ...d,
          pages: d.pages.map(p => ({ ...p, data: p.data.filter(t => !gone.has(t.id)) })),
        } : d));
      }
      unhide(ids);
      refreshAfterChange();
    }
  }, [getToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitRef = useRef(commitDelete);
  useEffect(() => { commitRef.current = commitDelete; }, [commitDelete]);
  useEffect(() => {
    const map = pending.current;
    return () => {
      // Leaving the page: send every pending delete now rather than drop it.
      for (const [key, b] of [...map]) {
        clearTimeout(b.timer);
        commitRef.current(key);
      }
    };
  }, []);

  function deleteWithUndo(txs: Transaction[]) {
    if (!txs.length) return;
    const key = ++batchSeq.current;
    const wait = txs.length > 1 ? BULK_UNDO_MS : UNDO_MS;
    setHidden(h => {
      const n = new Set(h);
      for (const t of txs) n.add(t.id);
      return n;
    });
    pending.current.set(key, { timer: setTimeout(() => commitDelete(key), wait), txs });
    const what = txs.length === 1 ? `“${txs[0].merchant}”` : `${txs.length} transactions`;
    const imported = txs.some(t => t.source !== 'MANUAL');
    toast.show(`Deleted ${what}${imported ? ' · re-importing the same statement may bring it back' : ''}`, {
      actionLabel: 'Undo',
      durationMs: wait - 300,
      onAction: () => {
        const b = pending.current.get(key);
        if (!b) return;
        clearTimeout(b.timer);
        pending.current.delete(key);
        unhide(b.txs.map(t => t.id));
      },
    });
  }

  // ── Select mode: tick rows (Shift-click for a range), then delete them ───
  const [selected, setSelected] = useState<Set<string> | null>(null); // null = not selecting
  const selecting = selected !== null;
  // The row whose edit form is open right under it (one at a time).
  const [editingId, setEditingId] = useState<string | null>(null);
  const lastPicked = useRef<string | null>(null);
  const selectedRows = useMemo(() => (selected ? rows.filter(r => selected.has(r.id)) : []), [rows, selected]);
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;

  // New filters/search = a different list, so start the selection over.
  useEffect(() => { setSelected(s => (s ? new Set() : s)); }, [filters]);

  // Esc leaves Select mode (unless a pop-up is open — that Esc is the pop-up's).
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);

  function pick(tx: Transaction, range: boolean) {
    // Read the anchor now — the state updater runs later, after it has moved.
    const from = range && lastPicked.current ? rows.findIndex(r => r.id === lastPicked.current) : -1;
    const to = rows.findIndex(r => r.id === tx.id);
    setSelected(prev => {
      const n = new Set(prev ?? []);
      if (from >= 0 && to >= 0 && from !== to) {
        const [a, b] = from < to ? [from, to] : [to, from];
        for (let i = a; i <= b; i++) n.add(rows[i].id);
      } else if (n.has(tx.id)) n.delete(tx.id);
      else n.add(tx.id);
      return n;
    });
    lastPicked.current = tx.id;
  }
  function deleteSelected() {
    if (!selectedRows.length) return;
    deleteWithUndo(selectedRows);
    setSelected(null);
  }

  // ── Set bank on the selected rows (fix a forgotten bank in one go) ───────
  const [showSetBank, setShowSetBank] = useState(false);
  type RowBank = Transaction['bank'];

  // Show the new bank on the rows straight away (the refetch confirms it).
  function patchBanks(next: Map<string, RowBank>) {
    queryClient.setQueriesData<InfiniteData<TransactionsResponse>>({ queryKey: ['transactions', 'list'] }, d => (d ? {
      ...d,
      pages: d.pages.map(p => ({ ...p, data: p.data.map(t => (next.has(t.id) ? { ...t, bank: next.get(t.id)! } : t)) })),
    } : d));
  }
  async function sendBank(ids: string[], bankId: string | null) {
    const token = (await getToken())!;
    for (let i = 0; i < ids.length; i += BULK_CHUNK) {
      await apiFetch('/transactions/bulk-bank', token, {
        method: 'POST',
        body: JSON.stringify({ ids: ids.slice(i, i + BULK_CHUNK), bankId }),
      });
    }
  }
  // Undo: put each row's old bank back (one request per old bank).
  async function restoreBanks(before: { id: string; bank: RowBank }[]) {
    patchBanks(new Map(before.map(b => [b.id, b.bank])));
    const groups = new Map<string, string[]>();
    for (const b of before) {
      const k = b.bank?.id ?? '';
      groups.set(k, [...(groups.get(k) ?? []), b.id]);
    }
    try {
      for (const [bankId, ids] of groups) await sendBank(ids, bankId || null);
    } catch {
      toast.show('Couldn’t undo the bank change.', { type: 'error' });
    } finally {
      refreshAfterChange();
    }
  }
  async function setBankForSelected(bankId: string | null) {
    setShowSetBank(false);
    const txs = selectedRows;
    if (!txs.length) return;
    const bank = bankId ? banks?.find(b => b.id === bankId) : undefined;
    const rowBank: RowBank = bank ? { id: bank.id, name: bank.name, color: bank.color } : null;
    const before = txs.map(t => ({ id: t.id, bank: t.bank }));
    const n = txs.length;
    patchBanks(new Map(txs.map(t => [t.id, rowBank])));
    setSelected(null);
    try {
      await sendBank(txs.map(t => t.id), bankId);
      toast.show(`${bank ? `${bank.name} set` : 'Bank removed'} on ${n} transaction${n === 1 ? '' : 's'}`, {
        type: 'success',
        actionLabel: 'Undo',
        onAction: () => { restoreBanks(before); },
      });
    } catch {
      patchBanks(new Map(before.map(b => [b.id, b.bank])));
      toast.show('Couldn’t change the bank. Try again.', { type: 'error' });
    } finally {
      refreshAfterChange();
    }
  }

  const hasFilters = !!(searchInput || f.type || f.categoryId || f.source || f.bankId || f.period !== 'all');
  function clearFilters() { setSearchInput(''); setF(prev => ({ ...DEFAULT_FILTERS, sort: prev.sort })); }

  // What's on (search excluded — it's always visible), for the folded summary
  // and the count on the Filters button. Each chip clears just that filter.
  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (f.period !== 'all') activeChips.push({
    key: 'period',
    label: f.period === 'custom' ? customLabel(f.from, f.to) : labelOf(PERIOD_CHIPS, f.period),
    clear: () => setF(prev => ({ ...prev, period: 'all', from: '', to: '' })),
  });
  if (f.type) activeChips.push({ key: 'type', label: labelOf(TYPE_CHIPS, f.type), clear: () => set('type', '') });
  if (f.source) activeChips.push({ key: 'source', label: labelOf(SOURCE_CHIPS, f.source), clear: () => set('source', '') });
  if (f.bankId) {
    const name = f.bankId === 'none' ? 'No bank' : `🏦 ${banks?.find(b => b.id === f.bankId)?.name ?? 'Bank'}`;
    activeChips.push({ key: 'bank', label: name, clear: () => set('bankId', '') });
  }
  if (f.categoryId) {
    const c = categories?.find(x => x.id === f.categoryId);
    activeChips.push({ key: 'cat', label: c ? `${c.icon} ${c.name}` : 'Category', clear: () => set('categoryId', '') });
  }
  if (f.sort !== 'newest') activeChips.push({ key: 'sort', label: labelOf(SORT_CHIPS, f.sort), clear: () => set('sort', 'newest') });
  const nFilters = activeChips.length;
  // Same maths as the phone: refunds count as money received.
  const { spent, received } = summarize(meta?.totals);

  function emptyHint() {
    if (search) return 'Try a different search term.';
    if (f.source === 'SMS') return 'No SMS transactions yet. Bank SMS come from the Velora phone app: run More → Import → Sync Bank SMS once; after that they come in automatically.';
    if (f.source === 'MANUAL') return 'Nothing typed in yet. Use “+ Add Transaction” to add one by hand.';
    if (f.source === 'STATEMENT') return 'No statement imports yet. Import a bank statement PDF or photo from the Import page.';
    if (f.bankId === 'none') return 'Every transaction here has a bank.';
    if (f.bankId) return 'Nothing tagged with this bank for these filters.';
    return hasFilters ? 'Try adjusting your filters.' : 'Add one, or import a bank statement.';
  }

  function renderRow(tx: Transaction) {
    const isSel = !!selected?.has(tx.id);
    const editing = !selecting && editingId === tx.id;
    return (
      <div key={tx.id} className={editing ? 'bg-indigo-50/40 dark:bg-indigo-500/5' : undefined}>
      <div
        data-testid="tx-row"
        className={`relative flex items-center transition-colors group ${
          isSel ? 'bg-indigo-50 dark:bg-indigo-500/10' : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'
        }`}
      >
        {tx.bank && (
          <span
            data-testid="bank-stripe"
            title={tx.bank.name}
            className="absolute left-0 top-2 bottom-2 w-1 rounded-r"
            style={{ backgroundColor: bankHex(tx.bank.color) }}
          />
        )}
        {selecting ? (
          // In Select mode a click ticks the row instead of opening it.
          <div
            className="flex-1 min-w-0 flex items-center gap-4 px-6 py-4 cursor-pointer select-none"
            onClick={e => pick(tx, e.shiftKey)}
          >
            <input
              type="checkbox"
              checked={isSel}
              onChange={() => {}}
              onClick={e => { e.stopPropagation(); pick(tx, e.shiftKey); }}
              aria-label={`Select ${tx.merchant}`}
              className="h-4 w-4 flex-shrink-0 accent-indigo-600 cursor-pointer"
            />
            {rowBody(tx)}
          </div>
        ) : (
          // A click opens the edit form right here, under the row.
          <button
            type="button"
            onClick={() => setEditingId(editing ? null : tx.id)}
            aria-expanded={editing}
            aria-controls={`edit-${tx.id}`}
            aria-label={`Edit ${tx.merchant}`}
            title={editing ? 'Close' : 'Click to edit'}
            className="flex-1 min-w-0 flex items-center gap-4 px-6 py-4 text-left cursor-pointer"
          >
            {rowBody(tx)}
          </button>
        )}

        {!selecting && (
          <button
            type="button"
            onClick={() => deleteWithUndo([tx])}
            aria-label={`Delete ${tx.merchant}`}
            title="Delete transaction (you can Undo)"
            className="mr-5 opacity-30 group-hover:opacity-100 focus:opacity-100 transition-opacity text-gray-400 dark:text-gray-500 hover:text-rose-400 text-lg"
          >
            🗑️
          </button>
        )}
      </div>
      {editing && (
        <div id={`edit-${tx.id}`} className="px-6 pb-5 pt-1">
          <TransactionEditForm
            id={tx.id}
            showFullPageLink
            onDone={() => setEditingId(null)}
            onCancel={() => setEditingId(null)}
          />
        </div>
      )}
      </div>
    );
  }

  function rowBody(tx: Transaction) {
    return (
      <>
          <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0 ${
            tx.type === 'CREDIT' ? 'bg-emerald-100 dark:bg-emerald-900/40'
            : tx.type === 'REFUND' ? 'bg-teal-50 dark:bg-teal-900/40'
            : tx.type === 'INVESTMENT' ? 'bg-indigo-50 dark:bg-indigo-900/40'
            : 'bg-rose-50 dark:bg-rose-900/40'
          }`}>
            {tx.type === 'REFUND' ? '↩️' : tx.type === 'INVESTMENT' ? '📊' : (tx.category?.icon ?? '📦')}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-medium text-gray-900 dark:text-white truncate">{tx.merchant}</p>
              {tx.type === 'INVESTMENT' && (
                <span className="text-xs bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-800 rounded-full px-2 py-0.5 flex-shrink-0 leading-none">Investment</span>
              )}
              {tx.type === 'REFUND' && (
                <span className="text-xs bg-teal-50 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 border border-teal-100 dark:border-teal-800 rounded-full px-2 py-0.5 flex-shrink-0 leading-none">Refund</span>
              )}
              {tx.source === 'MANUAL' && (
                <span className="text-xs bg-violet-50 dark:bg-violet-900/40 text-violet-500 dark:text-violet-400 border border-violet-100 dark:border-violet-800 rounded-full px-2 py-0.5 flex-shrink-0 leading-none">Manual</span>
              )}
              {tx.source === 'SMS' && (
                <span className="text-xs bg-blue-50 dark:bg-blue-900/40 text-blue-500 dark:text-blue-400 border border-blue-100 dark:border-blue-800 rounded-full px-2 py-0.5 flex-shrink-0 leading-none">SMS</span>
              )}
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
              {tx.category?.name ?? 'Uncategorized'}{byDate ? '' : ` · ${formatDate(tx.date)}`}{tx.bank ? ` · ${tx.bank.name}` : ''}
            </p>
            {tx.description && (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">💬 {tx.description}</p>
            )}
          </div>

          <div className={`font-semibold text-sm flex-shrink-0 ${
            tx.type === 'CREDIT' ? 'text-emerald-600'
            : tx.type === 'REFUND' ? 'text-teal-600'
            : tx.type === 'INVESTMENT' ? 'text-indigo-600'
            : 'text-rose-600'
          }`}>
            {tx.type === 'CREDIT' ? '+' : tx.type === 'REFUND' ? '↩' : tx.type === 'INVESTMENT' ? '→' : '-'}{formatINR(tx.amount)}
          </div>
      </>
    );
  }

  return (
    <>
      {showAdd && (
        <AddTransactionModal
          categories={categories ?? []}
          initialType={addType ?? undefined}
          onClose={() => { setShowAdd(false); setAddType(null); }}
          onSuccess={refreshAfterChange}
        />
      )}
      {showBanks && <BankManager onClose={() => setShowBanks(false)} />}
      {showSetBank && (
        <BankAskDialog
          count={selectedRows.length}
          title={`Set bank for ${selectedRows.length}`}
          message={`Pick the bank for the ${selectedRows.length === 1 ? 'selected transaction' : `${selectedRows.length} selected transactions`}.`}
          skipLabel="Remove their bank"
          onPick={id => setBankForSelected(id)}
          onSkip={() => setBankForSelected(null)}
          onCancel={() => setShowSetBank(false)}
        />
      )}

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Transactions</h1>
          <button
            type="button"
            onClick={() => { setAddType(null); setShowAdd(true); }}
            title="Add transaction (shortcut: N)"
            aria-keyshortcuts="n"
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90 shadow-sm"
          >
            <span className="text-base leading-none">+</span> Add Transaction
          </button>
        </div>

        {/* Search + a fold-away Filters panel */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-3 sm:p-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <input
                ref={searchRef}
                type="search"
                placeholder="Search merchant   ( / )"
                aria-label="Search merchant"
                aria-keyshortcuts="/"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 rounded-full px-4 py-2 pl-10 text-sm focus:outline-none focus:border-gray-400"
              />
              <span aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 dark:text-gray-500 text-sm">🔍</span>
            </div>
            <button
              type="button"
              onClick={() => filtersOpenPref.set(!filtersOpen)}
              aria-expanded={filtersOpen}
              aria-controls="tx-filter-panel"
              aria-label={nFilters ? `Filters, ${nFilters} on` : 'Filters'}
              className={`inline-flex items-center gap-2 rounded-full border pl-3 pr-1.5 py-1.5 text-sm font-semibold transition-colors flex-shrink-0 ${
                nFilters || filtersOpen
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                  : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
              }`}
            >
              <span>Filters</span>
              {nFilters > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-indigo-600 text-white text-xs leading-5 text-center">{nFilters}</span>
              )}
              {/* Circled down-arrow; turns to point up while open */}
              <span
                aria-hidden
                className={`w-6 h-6 rounded-full border border-current flex items-center justify-center text-xs transition-transform duration-200 ${filtersOpen ? 'rotate-180' : ''}`}
              >
                ▾
              </span>
            </button>
          </div>

          {/* Folded: what's on, each removable in one click */}
          {!filtersOpen && activeChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mt-3" aria-label="Active filters" data-testid="active-filters">
              {activeChips.map(c => (
                <button
                  key={c.key}
                  type="button"
                  onClick={c.clear}
                  aria-label={`Remove filter ${c.label}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 px-3 py-1 text-xs font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25"
                >
                  {c.label} <span aria-hidden className="opacity-70">✕</span>
                </button>
              ))}
              <button type="button" onClick={clearFilters} className="text-xs text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300">
                Clear all
              </button>
            </div>
          )}

          {filtersOpen && (
            <div id="tx-filter-panel" className="mt-4 space-y-4" style={{ animation: 'dropdownIn 0.15s ease-out' }}>
              <FilterGroup title="When">
                <ChipRow
                  label="Period"
                  options={PERIOD_CHIPS}
                  value={f.period}
                  onChange={v => setF(prev => ({
                    ...prev,
                    period: v,
                    // "Pick date" starts on today, so the list is never empty-handed.
                    ...(v === 'custom' ? (prev.from || prev.to ? {} : { from: dayKey(new Date()), to: '' }) : { from: '', to: '' }),
                  }))}
                />
                {f.period === 'custom' && (
                  <DatePick from={f.from} to={f.to} onChange={(from, to) => setF(prev => ({ ...prev, from, to }))} />
                )}
              </FilterGroup>
              <FilterGroup title="Type">
                <ChipRow label="Type" options={TYPE_CHIPS} value={f.type} onChange={v => set('type', v)} />
              </FilterGroup>
              <FilterGroup title="Source">
                <ChipRow label="Source" options={SOURCE_CHIPS} value={f.source} onChange={v => set('source', v)} />
              </FilterGroup>

              <FilterGroup title="Bank">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Bank">
                  <button type="button" aria-pressed={!f.bankId} onClick={() => set('bankId', '')} className={chipCls(!f.bankId)}>
                    All banks
                  </button>
                  {(banks ?? []).map(b => {
                    const hex = bankHex(b.color);
                    const on = f.bankId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set('bankId', on ? '' : b.id)}
                        className={chipCls(on)}
                        style={on ? { borderColor: hex } : undefined}
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: hex }} aria-hidden />
                        <span>{b.name}</span>
                        <span className="text-xs text-gray-400 dark:text-gray-500 font-normal">
                          last {bankLastLabel(b.lastTransactionAt)} · {b.transactionCount ?? 0}
                        </span>
                      </button>
                    );
                  })}
                  {(banks ?? []).length > 0 && (
                    <button type="button" aria-pressed={f.bankId === 'none'} onClick={() => set('bankId', f.bankId === 'none' ? '' : 'none')} className={chipCls(f.bankId === 'none')}>
                      No bank
                    </button>
                  )}
                </div>
              </FilterGroup>

              {(categories ?? []).length > 0 && (
                <FilterGroup title="Category">
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1" role="group" aria-label="Category">
                    <button type="button" aria-pressed={!f.categoryId} onClick={() => set('categoryId', '')} className={chipCls(!f.categoryId)}>
                      All categories
                    </button>
                    {(categories ?? []).map(c => (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={f.categoryId === c.id}
                        onClick={() => set('categoryId', f.categoryId === c.id ? '' : c.id)}
                        className={chipCls(f.categoryId === c.id)}
                      >
                        {c.icon} {c.name}
                      </button>
                    ))}
                  </div>
                </FilterGroup>
              )}

              <FilterGroup title="Sort">
                <ChipRow label="Sort" options={SORT_CHIPS} value={f.sort} onChange={v => set('sort', v)} />
              </FilterGroup>

              <div className="flex items-center justify-between gap-3 pt-1 border-t border-gray-100 dark:border-gray-700">
                {hasFilters ? (
                  <button type="button" onClick={clearFilters} className="pt-3 text-sm text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300">
                    Clear filters
                  </button>
                ) : <span />}
                <button
                  type="button"
                  onClick={() => filtersOpenPref.set(false)}
                  className="pt-3 text-sm font-semibold text-indigo-600 dark:text-indigo-300"
                >
                  Done ▴
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Count + totals + the way into Fix names & categories */}
        <div className="flex items-center justify-between gap-3 flex-wrap px-1">
          <div className="min-w-0">
            <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="tx-count">
              {meta ? `${total} transaction${total !== 1 ? 's' : ''}${search ? ` matching "${search}"` : ''}` : ' '}
            </p>
            {meta?.totals && total > 0 && (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5" data-testid="tx-totals">
                Spent <span className="font-semibold text-rose-600">{formatINR(spent)}</span>
                {' · '}Received <span className="font-semibold text-emerald-600">{formatINR(received)}</span>
                {' · '}{total} entr{total === 1 ? 'y' : 'ies'}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowBanks(true)}
            className="rounded-full border border-dashed border-violet-300 text-violet-600 dark:border-violet-500/50 dark:text-violet-300 px-3 py-1.5 text-sm font-semibold hover:bg-violet-50 dark:hover:bg-violet-500/10"
          >
            🏦 Manage banks
          </button>
          {rows.length > 0 && !selecting && (
            <button
              type="button"
              onClick={() => { lastPicked.current = null; setEditingId(null); setSelected(new Set()); }}
              className="rounded-full border border-gray-200 dark:border-gray-600 px-3 py-1.5 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              ☑ Select
            </button>
          )}
          <Link
            href="/cleanup"
            aria-label={toFix ? `Fix names and categories, ${toFix} need a look` : 'Fix names and categories'}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
              toFix
                ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200'
                : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
          >
            🧹 Fix names{toFix ? ` · ${toFix}` : ''}
          </Link>
          </div>
        </div>

        {selecting && (
          // Sticky so it stays reachable while scrolling a long list.
          <div
            role="toolbar"
            aria-label="Selected transactions"
            className="sticky top-[calc(var(--nav-h)+0.5rem)] z-20 flex items-center gap-2 flex-wrap rounded-2xl border-2 border-indigo-400 bg-white dark:bg-gray-800 px-4 py-2.5 shadow-md"
          >
            <p className="text-sm font-bold text-gray-900 dark:text-white" data-testid="selected-count">
              {selectedRows.length} selected
            </p>
            <p className="text-xs text-gray-400 dark:text-gray-500 hidden sm:block">Click rows to tick them · Shift-click picks a range</p>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelected(allSelected ? new Set() : new Set(rows.map(r => r.id)))}
                className="rounded-full border border-gray-200 dark:border-gray-600 px-3 py-1.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                {allSelected ? 'Select none' : `Select all ${rows.length} shown`}
              </button>
              <button
                type="button"
                onClick={() => setShowSetBank(true)}
                disabled={!selectedRows.length}
                className="rounded-full border border-gray-200 dark:border-gray-600 px-3 py-1.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40"
              >
                🏦 Set bank
              </button>
              <button
                type="button"
                onClick={deleteSelected}
                disabled={!selectedRows.length}
                className="rounded-full bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                🗑️ Delete{selectedRows.length ? ` ${selectedRows.length}` : ''}
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-full px-3 py-1.5 text-sm font-semibold text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Transaction rows */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          {isLoading ? (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="px-6 py-4 flex items-center gap-4 animate-pulse">
                  <div className="w-10 h-10 bg-gray-100 dark:bg-gray-700 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-32" />
                    <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded w-20" />
                  </div>
                  <div className="h-5 bg-gray-100 dark:bg-gray-700 rounded w-20" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div role="alert" className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">Couldn’t load transactions.</p>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Check your connection. If Velora was idle, the server may still be waking up.</p>
              <button
                type="button"
                onClick={() => refetch()}
                className="mt-3 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
              >
                Try again
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-3xl">📭</p>
              <p className="text-sm font-semibold text-gray-500 dark:text-gray-400 mt-2">No transactions found.</p>
              <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">{emptyHint()}</p>
              {f.source === 'STATEMENT' && !search && (
                <Link href="/import" className="inline-block mt-3 text-sm font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Go to Import →</Link>
              )}
            </div>
          ) : byDate ? (
            dayGroups.map((g, i) => (
              <section key={`${g.key}-${i}`} aria-label={g.label}>
                <h2 className="px-6 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/40 border-b border-gray-100 dark:border-gray-700">
                  {g.label}
                </h2>
                <div className="divide-y divide-gray-100 dark:divide-gray-700 border-b border-gray-100 dark:border-gray-700">
                  {g.rows.map(renderRow)}
                </div>
              </section>
            ))
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">{rows.map(renderRow)}</div>
          )}
        </div>

        {hasNextPage && (
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="rounded-full border border-gray-200 dark:border-gray-700 dark:text-gray-300 px-5 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
            >
              {isFetchingNextPage ? 'Loading…' : 'Load more'}
            </button>
            <p className="text-xs text-gray-400 dark:text-gray-500">Showing {rows.length} of {total}</p>
          </div>
        )}
      </div>
    </>
  );
}
