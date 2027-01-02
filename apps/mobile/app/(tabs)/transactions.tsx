import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import {
  View,
  Text,
  SectionList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useScrollToTop } from '@react-navigation/native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { apiFetch } from '@/lib/api';
import AddTransactionSheet, { type EditingTransaction } from '@/components/AddTransactionSheet';
import TxFilterSheet, { type FilterBank } from '@/components/TxFilterSheet';
import SwipeRow from '@/components/SwipeRow';
import BankAskModal from '@/components/BankAskModal';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { SkeletonList } from '@/components/Skeleton';
import { hMedium, hSelect, hSuccess } from '@/lib/haptics';
import type { Theme } from '@/lib/theme';
import { bankColor } from '@/lib/bankColors';
import { CLEANUP_KEY, attentionCount, useLooksFine, type CleanupResponse } from '@/lib/cleanup';
import {
  DEFAULT_FILTERS, SORT_LABEL, SOURCE_LABEL, TYPE_LABEL,
  activeFilterCount, filterParams, groupByDay, periodLabel, summarize,
  type TxFilters, type TxType, type TypeTotal,
} from '@income/core/txView';

const PAGE_SIZE = 30;
const UNDO_MS = 4500;      // a swiped-away row is only deleted on the server after the Undo window
const BULK_UNDO_MS = 7000; // a little longer when many go at once
const BULK_CHUNK = 200;    // ids per bulk-delete request (server caps at 500)

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

interface Transaction {
  id: string;
  merchant: string;
  amount: number;
  date: string;
  type: TxType;
  source: 'TAKEOUT' | 'GMAIL' | 'MANUAL' | 'SMS' | 'STATEMENT';
  description: string | null;
  category: { id: string; name: string; icon: string } | null;
  bank: { id: string; name: string; color: string } | null;
  upiId?: string | null;
}

interface TransactionsResponse {
  data: Transaction[];
  meta: { total: number; page: number; totalPages: number; totals?: Partial<Record<string, TypeTotal>> };
}

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const SIGN: Record<TxType, string> = { CREDIT: '+', REFUND: '+', DEBIT: '−', INVESTMENT: '→', TRANSFER: '⇄' };

export default function TransactionsScreen() {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const listRef = useRef<SectionList<Transaction>>(null);
  useScrollToTop(listRef); // re-tap the Transactions tab → scroll to top

  const [searchInput, setSearchInput] = useState('');
  const search = useDebounce(searchInput, 300);
  const [filters, setFilters] = useState<TxFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [showSheet, setShowSheet] = useState(false);
  const [editingTx, setEditingTx] = useState<EditingTransaction | null>(null);
  const [newType, setNewType] = useState<'DEBIT' | 'CREDIT' | undefined>(undefined);

  // Quick-add widget: velora://transactions?add=expense|income opens the Add
  // sheet with that type preselected. The param is cleared so it fires once.
  const { add: addParam } = useLocalSearchParams<{ add?: string }>();
  useEffect(() => {
    if (addParam !== 'expense' && addParam !== 'income') return;
    setEditingTx(null);
    setNewType(addParam === 'income' ? 'CREDIT' : 'DEBIT');
    setShowSheet(true);
    router.setParams({ add: undefined });
  }, [addParam]); // eslint-disable-line react-hooks/exhaustive-deps

  // Deep links from other screens open a filtered list, e.g.
  // router.push({ pathname: '/(tabs)/transactions', params: { categoryId, period: 'this-month' } }).
  // Applied once (replacing the current filters, search cleared), then cleared so
  // coming back to the tab later doesn't re-apply them.
  const link = useLocalSearchParams<{
    categoryId?: string; type?: string; bankId?: string; period?: string; from?: string; to?: string;
  }>();
  useEffect(() => {
    const { categoryId, type, bankId, period, from, to } = link;
    if (!categoryId && !type && !bankId && !period && !from && !to) return;
    const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
    const next: TxFilters = { ...DEFAULT_FILTERS };
    if (categoryId) next.categoryId = categoryId;
    if (bankId) next.bankId = bankId;
    if (type && (type === 'DEBIT' || type === 'CREDIT' || type === 'REFUND' || type === 'INVESTMENT' || type === 'TRANSFER')) next.type = type;
    if (isDay(from) || isDay(to)) {
      next.period = 'custom';
      next.from = isDay(from) ? from : to;
      if (isDay(from) && isDay(to) && to !== from) next.to = to;
    } else if (period && (['all', 'this-month', 'last-month', 'last-3', 'this-year'] as const).includes(period as never)) {
      next.period = period as TxFilters['period'];
    }
    setFilters(next);
    setSearchInput('');
    router.setParams({ categoryId: undefined, type: undefined, bankId: undefined, period: undefined, from: undefined, to: undefined });
  }, [link.categoryId, link.type, link.bankId, link.period, link.from, link.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const effective = useMemo(() => ({ ...filters, search }), [filters, search]);
  // Period ranges are fixed when the filter is picked, so the query key stays stable.
  const params = useMemo(() => filterParams(effective), [effective]);

  function invalidateMoney() {
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }); // summary/charts include these
    queryClient.invalidateQueries({ queryKey: ['tx-history'] }); // Velora Brain's history
    queryClient.invalidateQueries({ queryKey: ['banks'] });      // per-bank counts
    queryClient.invalidateQueries({ queryKey: CLEANUP_KEY });
  }

  // ── list: endless scroll, 30 at a time; page 1 also carries the totals ────
  const list = useInfiniteQuery({
    queryKey: ['transactions', 'list', params],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const qs = new URLSearchParams({
        ...params,
        page: String(pageParam),
        limit: String(PAGE_SIZE),
        ...(pageParam === 1 && { totals: '1' }),
      });
      return apiFetch<TransactionsResponse>(`/transactions?${qs}`, (await getToken())!);
    },
    getNextPageParam: last => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
    staleTime: 2 * 60 * 1000,
  });

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => apiFetch<{ id: string; name: string; icon: string }[]>('/transactions/categories', (await getToken())!),
    staleTime: 10 * 60 * 1000,
  });

  const { data: banks } = useQuery({
    queryKey: ['banks'],
    queryFn: async () => apiFetch<FilterBank[]>('/banks', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });

  // How many names look wrong — shown on the "Fix names" pill (shared with that screen).
  const { data: cleanup } = useQuery({
    queryKey: CLEANUP_KEY,
    queryFn: async () => apiFetch<CleanupResponse>('/transactions/cleanup', (await getToken())!),
    staleTime: 5 * 60 * 1000,
  });
  const { fine } = useLooksFine();
  const toFix = cleanup ? attentionCount(cleanup.groups, fine) : 0;

  // ── delete with Undo: one row (swipe) or many (multi-select) ─────────────
  // Rows disappear at once; the server delete is only sent when the Undo
  // window closes. Each delete is a "batch" with one timer, so one Undo brings
  // back everything that went together. Leaving the screen sends any pending
  // deletes straight away.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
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
      hSuccess();
    } catch {
      toast.show(ids.length === 1
        ? `Couldn’t delete “${batch.txs[0].merchant}”`
        : `Couldn’t delete ${ids.length - gone.size} of those ${ids.length} transactions`, { type: 'error' });
    } finally {
      // Drop what was deleted from the cached pages BEFORE un-hiding, or it
      // would flash back until the (slow, page-by-page) refetch finishes.
      if (gone.size) {
        queryClient.setQueriesData<InfiniteData<TransactionsResponse>>({ queryKey: ['transactions', 'list'] }, d => (d ? {
          ...d,
          pages: d.pages.map(p => ({ ...p, data: p.data.filter(t => !gone.has(t.id)) })),
        } : d));
      }
      unhide(ids);
      invalidateMoney();
    }
  }, [getToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitRef = useRef(commitDelete);
  commitRef.current = commitDelete;
  useEffect(() => () => {
    // Unmount: flush every pending delete now rather than dropping it.
    for (const [key, b] of [...pending.current]) {
      clearTimeout(b.timer);
      commitRef.current(key);
    }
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
    toast.show(`Deleted ${what}${imported ? ' · a re-import may bring it back' : ''}`, {
      actionLabel: 'Undo',
      duration: wait - 300,
      onAction: () => {
        const b = pending.current.get(key);
        if (!b) return;
        clearTimeout(b.timer);
        pending.current.delete(key);
        unhide(b.txs.map(t => t.id));
      },
    });
  }

  // ── multi-select: long-press a row to start, tap to add/remove ───────────
  // null = not selecting. Ids of rows that leave the list (filter change,
  // deleted) are ignored — only what's on screen can be deleted.
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selecting = selected !== null;
  const exitSelect = () => setSelected(null);

  function startSelect(tx: Transaction) {
    hMedium();
    setSelected(new Set([tx.id]));
  }
  function toggleSelect(tx: Transaction) {
    hSelect();
    setSelected(s => {
      if (!s) return s;
      const n = new Set(s);
      if (n.has(tx.id)) n.delete(tx.id); else n.add(tx.id);
      return n;
    });
  }

  // A new search/filter is a different list — start the selection over.
  useEffect(() => { setSelected(null); }, [params]);

  // Android back button leaves selection mode instead of the screen.
  useEffect(() => {
    if (!selecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setSelected(null); return true; });
    return () => sub.remove();
  }, [selecting]);

  function openAdd() {
    setEditingTx(null);
    setNewType(undefined);
    setShowSheet(true);
  }

  function openEdit(tx: Transaction) {
    setEditingTx({
      id: tx.id,
      merchant: tx.merchant,
      amount: tx.amount,
      date: tx.date,
      type: tx.type,
      description: tx.description,
      category: tx.category ? { id: tx.category.id } : null,
      bank: tx.bank ? { id: tx.bank.id } : null,
      upiId: tx.upiId ?? null,
    });
    setShowSheet(true);
  }

  // ── derived view ──────────────────────────────────────────────────────────
  const pages = list.data?.pages;
  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: Transaction[] = [];
    for (const p of pages ?? []) {
      for (const t of p.data) {
        if (seen.has(t.id) || hidden.has(t.id)) continue; // de-dupe across page edges
        seen.add(t.id);
        out.push(t);
      }
    }
    return out;
  }, [pages, hidden]);
  const selectedRows = useMemo(() => (selected ? rows.filter(r => selected.has(r.id)) : []), [rows, selected]);
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;

  function toggleAll() {
    hSelect();
    setSelected(allSelected ? new Set() : new Set(rows.map(r => r.id)));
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
  // Undo: put each row's old bank back (grouped, one request per old bank).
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
      toast.show('Couldn’t undo the bank change', { type: 'error' });
    } finally {
      invalidateMoney();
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
      hSuccess();
      toast.show(`${bank ? `${bank.name} set` : 'Bank removed'} on ${n} transaction${n === 1 ? '' : 's'}`, {
        actionLabel: 'Undo',
        duration: 6000,
        onAction: () => { restoreBanks(before); },
      });
    } catch {
      patchBanks(new Map(before.map(b => [b.id, b.bank])));
      toast.show('Couldn’t change the bank — try again', { type: 'error' });
    } finally {
      invalidateMoney();
    }
  }

  const byDate = filters.sort === 'newest' || filters.sort === 'oldest';
  const sections = useMemo(
    () => (byDate ? groupByDay(rows) : rows.length ? [{ key: 'all', title: '', net: 0, data: rows }] : []),
    [rows, byDate],
  );

  const first = pages?.[0];
  const total = first?.meta.total ?? 0;
  const summary = summarize(first?.meta.totals);
  const nFilters = activeFilterCount(filters);
  const bankName = (id: string) => (id === 'none' ? 'No bank' : banks?.find(b => b.id === id)?.name ?? 'Bank');
  const catName = (id: string) => {
    const cat = categories?.find(x => x.id === id);
    return cat ? `${cat.icon} ${cat.name}` : 'Category';
  };

  // Removable chips for every active filter, so it's obvious why the list is short.
  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.period !== 'all') activeChips.push({ key: 'period', label: periodLabel(filters), clear: () => setFilters(f => ({ ...f, period: 'all', from: '', to: '' })) });
  if (filters.type) activeChips.push({ key: 'type', label: TYPE_LABEL[filters.type], clear: () => setFilters(f => ({ ...f, type: '' })) });
  if (filters.bankId) activeChips.push({ key: 'bank', label: bankName(filters.bankId), clear: () => setFilters(f => ({ ...f, bankId: '' })) });
  if (filters.categoryId) activeChips.push({ key: 'cat', label: catName(filters.categoryId), clear: () => setFilters(f => ({ ...f, categoryId: '' })) });
  if (filters.source) activeChips.push({ key: 'source', label: SOURCE_LABEL[filters.source], clear: () => setFilters(f => ({ ...f, source: '' })) });
  if (filters.sort !== 'newest') activeChips.push({ key: 'sort', label: SORT_LABEL[filters.sort], clear: () => setFilters(f => ({ ...f, sort: 'newest' })) });

  const header = (
    <View>
      {/* Summary for whatever is currently shown */}
      <View style={styles.summary}>
        <View style={styles.summaryTop}>
          <Text style={styles.summaryTitle}>{periodLabel(filters)}</Text>
          <TouchableOpacity
            style={[styles.fixPill, toFix > 0 && styles.fixPillAlert]}
            onPress={() => { hSelect(); router.push('/cleanup'); }}
            accessibilityRole="button"
            accessibilityLabel={toFix ? `Fix names and categories, ${toFix} need a look` : 'Fix names and categories'}
          >
            <Text style={[styles.fixPillText, toFix > 0 && styles.fixPillTextAlert]}>🧹 Fix names{toFix ? ` · ${toFix}` : ''}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Spent</Text>
            <Text style={[styles.summaryValue, styles.debitText]}>{formatINR(summary.spent)}</Text>
          </View>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>Received</Text>
            <Text style={[styles.summaryValue, styles.credit]}>{formatINR(summary.received)}</Text>
          </View>
          {summary.invested > 0 && (
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Invested</Text>
              <Text style={[styles.summaryValue, styles.investment]}>{formatINR(summary.invested)}</Text>
            </View>
          )}
        </View>
        <Text style={styles.summaryCount} numberOfLines={1}>
          {list.data ? `${total} transaction${total === 1 ? '' : 's'}${search.trim() ? ` matching “${search.trim()}”` : ''}` : ' '}
        </Text>
      </View>

      {activeChips.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.activeRow}>
          {activeChips.map(ch => (
            <TouchableOpacity
              key={ch.key}
              style={styles.activeChip}
              onPress={() => { hSelect(); ch.clear(); }}
              accessibilityLabel={`Remove filter ${ch.label}`}
            >
              <Text style={styles.activeChipText}>{ch.label}  ✕</Text>
            </TouchableOpacity>
          ))}
          {activeChips.length > 1 && (
            <TouchableOpacity onPress={() => { hSelect(); setFilters({ ...DEFAULT_FILTERS }); }} style={styles.clearAll}>
              <Text style={styles.clearAllText}>Clear all</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}
    </View>
  );

  const renderRow = ({ item: tx }: { item: Transaction }) => {
    const isSel = !!selected?.has(tx.id);
    const sub = [
      tx.category?.name ?? 'Uncategorised',
      tx.bank?.name,
      !byDate ? shortDate(tx.date) : null,
      tx.source === 'SMS' ? '📩' : tx.source === 'MANUAL' ? '✍️' : null,
    ].filter(Boolean).join(' · ');
    const tone = tx.type === 'CREDIT' || tx.type === 'REFUND' ? styles.credit
      : tx.type === 'INVESTMENT' ? styles.investment
      : tx.type === 'TRANSFER' ? styles.transfer
      : null;
    return (
      <View style={styles.rowWrap}>
      <SwipeRow onDelete={() => deleteWithUndo([tx])} disabled={selecting}>
        <TouchableOpacity
          style={[styles.row, isSel && styles.rowSelected]}
          activeOpacity={0.7}
          onPress={() => (selecting ? toggleSelect(tx) : openEdit(tx))}
          onLongPress={() => (selecting ? toggleSelect(tx) : startSelect(tx))}
          accessibilityState={selecting ? { selected: isSel } : undefined}
          accessibilityHint={selecting
            ? 'Tap to select or unselect.'
            : 'Tap to edit. Swipe left to delete. Long-press to select several.'}
        >
          {tx.bank && <View style={[styles.bankStripe, { backgroundColor: bankColor(tx.bank.color).base }]} />}
          {selecting && (
            <View style={[styles.check, isSel && styles.checkOn]}>
              {isSel && <Text style={styles.checkMark}>✓</Text>}
            </View>
          )}
          <View style={[styles.iconBox, { backgroundColor: c.chipBg }]}>
            <Text style={styles.icon}>{tx.type === 'REFUND' ? '↩️' : tx.type === 'INVESTMENT' ? '📊' : (tx.category?.icon ?? '📦')}</Text>
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.merchant} numberOfLines={1}>{tx.merchant}</Text>
            <Text style={styles.meta} numberOfLines={1}>{sub}</Text>
            {tx.description ? <Text style={styles.note} numberOfLines={1}>💬 {tx.description}</Text> : null}
          </View>
          <View style={styles.amountCol}>
            <Text style={[styles.amount, tone]}>{SIGN[tx.type] ?? ''}{formatINR(tx.amount)}</Text>
            {tx.type === 'REFUND' && <Text style={styles.typeTag}>Refund</Text>}
            {tx.type === 'INVESTMENT' && <Text style={styles.typeTag}>Investment</Text>}
            {tx.type === 'TRANSFER' && <Text style={styles.typeTag}>Transfer</Text>}
          </View>
        </TouchableOpacity>
      </SwipeRow>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <AddTransactionSheet
        visible={showSheet}
        editing={editingTx}
        initialType={newType}
        categories={categories ?? []}
        onClose={() => { setShowSheet(false); setEditingTx(null); }}
        onSuccess={saved => {
          invalidateMoney();
          // Edits update the row in place (and may show their own "remember name" toast).
          if (saved && !saved.isEdit) toast.show(`Added ${formatINR(saved.amount)} · ${saved.merchant}`, { type: 'success' });
        }}
      />
      <TxFilterSheet
        visible={showFilters}
        filters={filters}
        onChange={setFilters}
        onClose={() => setShowFilters(false)}
        categories={categories ?? []}
        banks={banks ?? []}
        resultCount={list.isFetching && !list.isFetchingNextPage ? undefined : total}
      />

      {selecting ? (
        // Multi-select bar — replaces search + chips while picking rows.
        <View style={styles.selectBar}>
          <View style={styles.selectTop}>
            <TouchableOpacity onPress={exitSelect} style={styles.selectClose} accessibilityRole="button" accessibilityLabel="Stop selecting">
              <Text style={styles.selectCloseText}>✕</Text>
            </TouchableOpacity>
            <View style={styles.selectInfo}>
              <Text style={styles.selectCount}>{selectedRows.length} selected</Text>
              <Text style={styles.selectHint} numberOfLines={1}>
                {selectedRows.length ? 'Tap rows to add or remove' : 'Tap rows to pick them'}
              </Text>
            </View>
            <TouchableOpacity onPress={toggleAll} style={styles.selectAll} accessibilityRole="button"
              accessibilityLabel={allSelected ? 'Unselect all' : `Select all ${rows.length} shown`}>
              <Text style={styles.selectAllText}>{allSelected ? 'None' : `All ${rows.length}`}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.selectActions}>
            <TouchableOpacity
              onPress={() => { hSelect(); setShowSetBank(true); }}
              disabled={!selectedRows.length}
              style={[styles.selectBank, !selectedRows.length && styles.selectDeleteOff]}
              accessibilityRole="button"
              accessibilityLabel={`Set bank for ${selectedRows.length} selected`}
            >
              <Text style={styles.selectBankText}>🏦 Set bank</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={deleteSelected}
              disabled={!selectedRows.length}
              style={[styles.selectDelete, !selectedRows.length && styles.selectDeleteOff]}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${selectedRows.length} selected`}
            >
              <Text style={styles.selectDeleteText}>🗑 Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
      <>
      {/* Search + one Filters button (everything else lives in the sheet) */}
      <View style={styles.topRow}>
        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Search names…"
            style={styles.searchInput}
            placeholderTextColor={c.textFaint}
            returnKeyType="search"
          />
          {searchInput.length > 0 && (
            <TouchableOpacity onPress={() => setSearchInput('')} style={styles.clearBtn} accessibilityLabel="Clear search">
              <Text style={styles.clearBtnText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity
          style={[styles.filterBtn, nFilters > 0 && styles.filterBtnActive]}
          onPress={() => { hSelect(); setShowFilters(true); }}
          accessibilityRole="button"
          accessibilityLabel={nFilters ? `Filters, ${nFilters} on` : 'Filters'}
        >
          <Text style={[styles.filterBtnText, nFilters > 0 && styles.filterBtnTextActive]}>
            ⚙︎ Filters{nFilters ? ` · ${nFilters}` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Quick type switch — the filter people change most */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.quickRow} contentContainerStyle={styles.quickRowInner}>
        {(['', 'DEBIT', 'CREDIT', 'REFUND', 'INVESTMENT'] as const).map(t => (
          <TouchableOpacity
            key={t || 'all'}
            onPress={() => { hSelect(); setFilters(f => ({ ...f, type: t })); }}
            style={[styles.chip, filters.type === t && styles.chipActive]}
            accessibilityState={{ selected: filters.type === t }}
          >
            <Text style={[styles.chipText, filters.type === t && styles.chipTextActive]}>{t ? TYPE_LABEL[t] : 'All'}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      </>
      )}

      {list.isLoading ? (
        <SkeletonList count={7} />
      ) : (
        <SectionList
          ref={listRef}
          sections={sections}
          keyExtractor={item => item.id}
          renderItem={renderRow}
          renderSectionHeader={({ section }) => (section.title ? (
            <View style={styles.dayHeader}>
              <Text style={styles.dayTitle}>{section.title}</Text>
              {section.net !== 0 && (
                <Text style={[styles.dayNet, section.net > 0 && styles.credit]}>
                  {section.net > 0 ? '+' : '−'}{formatINR(Math.abs(section.net))}
                </Text>
              )}
            </View>
          ) : null)}
          stickySectionHeadersEnabled
          extraData={selected}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          onEndReachedThreshold={0.5}
          onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage(); }}
          refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => list.refetch()} />}
          ListEmptyComponent={
            list.isError ? (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyIcon}>⚠️</Text>
                <Text style={styles.emptyText}>Couldn’t load transactions.</Text>
                <TouchableOpacity onPress={() => list.refetch()} style={styles.emptyBtn}>
                  <Text style={styles.emptyBtnText}>Try again</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.emptyContainer}>
                <Text style={styles.emptyIcon}>📭</Text>
                <Text style={styles.emptyText}>No transactions found.</Text>
                {search.trim() ? <Text style={styles.emptyHint}>Try a different search.</Text>
                  : filters.source === 'SMS' ? <Text style={styles.emptyHint}>No SMS transactions yet. Run More → Import → Sync Bank SMS once; after that they come in automatically.</Text>
                  : null}
                {(nFilters > 0 || search.trim()) && (
                  <TouchableOpacity onPress={() => { setFilters({ ...DEFAULT_FILTERS }); setSearchInput(''); }} style={styles.emptyBtn}>
                    <Text style={styles.emptyBtnText}>Clear filters</Text>
                  </TouchableOpacity>
                )}
              </View>
            )
          }
          ListFooterComponent={
            list.isFetchingNextPage ? <ActivityIndicator style={{ marginVertical: 16 }} color={c.textMuted} />
              : rows.length > 0 && !list.hasNextPage && total > PAGE_SIZE ? <Text style={styles.endText}>That’s everything · {total} transactions</Text>
              : null
          }
        />
      )}

      <BankAskModal
        visible={showSetBank}
        count={selectedRows.length}
        title={`Set bank for ${selectedRows.length}`}
        message={`Pick the bank for the ${selectedRows.length === 1 ? 'selected transaction' : `${selectedRows.length} selected transactions`}.`}
        skipLabel="Remove their bank"
        onPick={id => setBankForSelected(id)}
        onSkip={() => setBankForSelected(null)}
        onCancel={() => setShowSetBank(false)}
      />
      {!selecting && (
        <TouchableOpacity style={styles.fab} onPress={openAdd} accessibilityLabel="Add transaction">
          <Text style={styles.fabText}>+</Text>
        </TouchableOpacity>
      )}
    </SafeAreaView>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },

  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 12, marginBottom: 8 },
  searchBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    backgroundColor: c.card, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder,
    paddingHorizontal: 12, paddingVertical: 9,
  },
  searchIcon: { fontSize: 13, marginRight: 8 },
  searchInput: { flex: 1, fontSize: 14, color: c.text, padding: 0 },
  clearBtn: { padding: 4 },
  clearBtnText: { color: c.textFaint, fontSize: 14 },
  filterBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.card },
  filterBtnActive: { backgroundColor: c.contrast, borderColor: c.contrast },
  filterBtnText: { fontSize: 13, fontWeight: '600', color: c.textMuted },
  filterBtnTextActive: { color: c.contrastText },

  selectBar: {
    gap: 8, marginHorizontal: 12, marginTop: 12, marginBottom: 8, paddingVertical: 8, paddingHorizontal: 10,
    backgroundColor: c.card, borderRadius: 16, borderWidth: 1.5, borderColor: c.primary,
  },
  selectTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  selectActions: { flexDirection: 'row', gap: 8 },
  selectBank: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.chipBg },
  selectBankText: { fontSize: 13, fontWeight: '700', color: c.text },
  selectClose: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.chipBg },
  selectCloseText: { fontSize: 14, color: c.textMuted, fontWeight: '700' },
  selectInfo: { flex: 1, minWidth: 0 },
  selectCount: { fontSize: 15, fontWeight: '800', color: c.text },
  selectHint: { fontSize: 11, color: c.textFaint },
  selectAll: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder },
  selectAllText: { fontSize: 12.5, fontWeight: '700', color: c.text },
  selectDelete: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 99, backgroundColor: c.danger },
  selectDeleteOff: { opacity: 0.4 },
  selectDeleteText: { fontSize: 13, fontWeight: '700', color: c.onColor },

  // flexGrow/Shrink 0: a horizontal ScrollView otherwise stretches or gets squashed by the list.
  quickRow: { flexGrow: 0, flexShrink: 0, marginBottom: 6 },
  quickRowInner: { gap: 8, paddingHorizontal: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 99, backgroundColor: c.card, borderWidth: 1, borderColor: c.inputBorder },
  chipActive: { backgroundColor: c.contrast, borderColor: c.contrast },
  chipText: { fontSize: 13, color: c.textMuted },
  chipTextActive: { color: c.contrastText },

  summary: { backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder, padding: 14, marginBottom: 10 },
  summaryTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  summaryTitle: { fontSize: 13, fontWeight: '700', color: c.textMuted },
  summaryRow: { flexDirection: 'row', gap: 16 },
  summaryCell: { flex: 1 },
  summaryLabel: { fontSize: 11, color: c.textFaint, marginBottom: 2 },
  summaryValue: { fontSize: 18, fontWeight: '800', color: c.text },
  summaryCount: { fontSize: 12, color: c.textFaint, marginTop: 8 },
  fixPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: c.chipBorder, backgroundColor: c.chipBg },
  fixPillAlert: { borderColor: c.warning },
  fixPillText: { fontSize: 12, color: c.textMuted, fontWeight: '600' },
  fixPillTextAlert: { color: c.text },

  activeRow: { gap: 8, paddingBottom: 10, alignItems: 'center' },
  activeChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.chipBorder },
  activeChipText: { fontSize: 12, color: c.text, fontWeight: '600' },
  clearAll: { paddingHorizontal: 6, paddingVertical: 5 },
  clearAllText: { fontSize: 12, color: c.primary, fontWeight: '700' },

  list: { paddingHorizontal: 12, paddingBottom: 88 },
  dayHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    backgroundColor: c.bg, paddingTop: 10, paddingBottom: 6, paddingHorizontal: 4,
  },
  dayTitle: { fontSize: 13, fontWeight: '700', color: c.textMuted },
  dayNet: { fontSize: 12, fontWeight: '600', color: c.textFaint },

  rowWrap: { marginBottom: 6 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: c.card, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, gap: 12,
    overflow: 'hidden', // so the bank stripe follows the rounded corners
  },
  rowSelected: { backgroundColor: c.chipBg, borderWidth: 1.5, borderColor: c.primary, paddingVertical: 10.5, paddingHorizontal: 12.5 },
  check: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.inputBorder,
    alignItems: 'center', justifyContent: 'center', marginRight: -2,
  },
  checkOn: { backgroundColor: c.primary, borderColor: c.primary },
  checkMark: { color: c.onColor, fontSize: 13, fontWeight: '800', lineHeight: 15 },
  // Left colour stripe = which bank this transaction came from.
  bankStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  iconBox: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 18 },
  rowBody: { flex: 1, minWidth: 0 },
  merchant: { fontSize: 14.5, fontWeight: '600', color: c.text },
  meta: { fontSize: 12, color: c.textFaint, marginTop: 2 },
  note: { fontSize: 11.5, color: c.textMuted, marginTop: 3, fontStyle: 'italic' },
  amountCol: { alignItems: 'flex-end' },
  amount: { fontSize: 14.5, fontWeight: '700', color: c.text },
  typeTag: { fontSize: 10, color: c.textFaint, marginTop: 2 },
  credit: { color: c.successDeep },
  debitText: { color: c.danger },
  investment: { color: c.primaryDeep },
  transfer: { color: c.textMuted },

  fab: {
    position: 'absolute', bottom: 20, right: 20,
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center',
    shadowColor: c.primary, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 8, elevation: 6,
  },
  fabText: { color: c.onColor, fontSize: 26, lineHeight: 28, fontWeight: '300' },

  emptyContainer: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyIcon: { fontSize: 32, marginBottom: 8 },
  emptyText: { textAlign: 'center', color: c.textMuted, fontSize: 15, fontWeight: '600' },
  emptyHint: { textAlign: 'center', color: c.textFaint, fontSize: 13, marginTop: 4 },
  emptyBtn: { marginTop: 14, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.card },
  emptyBtnText: { fontSize: 13, fontWeight: '600', color: c.text },
  endText: { textAlign: 'center', color: c.textFaint, fontSize: 12, marginVertical: 18 },
});
