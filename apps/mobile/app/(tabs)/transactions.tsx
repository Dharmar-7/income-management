import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useScrollToTop } from '@react-navigation/native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { apiFetch } from '@/lib/api';
import AddTransactionSheet, { type EditingTransaction } from '@/components/AddTransactionSheet';
import AppAlert from '@/components/AppAlert';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { SkeletonList } from '@/components/Skeleton';
import { hSelect, hSuccess } from '@/lib/haptics';
import type { Theme } from '@/lib/theme';
import { bankColor } from '@/lib/bankColors';

interface BankStat {
  id: string;
  name: string;
  color: string;
  transactionCount: number;
  lastTransactionAt: string | null;
}

// ─── Debounce hook — same concept as the web app ─────────────────────────────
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
  type: 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT' | 'TRANSFER';
  source: 'TAKEOUT' | 'GMAIL' | 'MANUAL' | 'SMS';
  description: string | null;
  category: { id: string; name: string; icon: string } | null;
  bank: { id: string; name: string; color: string } | null;
  upiId?: string | null;
}

interface TransactionsResponse {
  data: Transaction[];
  meta: { total: number; page: number; totalPages: number };
}

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n);
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

export default function TransactionsScreen() {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const listRef = useRef<FlatList<Transaction>>(null);
  useScrollToTop(listRef); // re-tap the Transactions tab → scroll to top
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounce(searchInput, 300);
  const [type, setType] = useState('');
  // Where the transaction came from ('' = any): bank SMS, typed in, or a statement.
  const [source, setSource] = useState<'' | 'SMS' | 'MANUAL' | 'STATEMENT'>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [showSheet, setShowSheet] = useState(false);
  const [editingTx, setEditingTx] = useState<EditingTransaction | null>(null);
  const [newType, setNewType] = useState<'DEBIT' | 'CREDIT' | undefined>(undefined);

  // Quick-add widget: velora://transactions?add=expense|income opens the Add
  // sheet with that type preselected. The param is cleared so it fires once.
  const { add: addParam } = useLocalSearchParams<{ add?: string }>();
  const router = useRouter();
  useEffect(() => {
    if (addParam !== 'expense' && addParam !== 'income') return;
    setEditingTx(null);
    setNewType(addParam === 'income' ? 'CREDIT' : 'DEBIT');
    setShowSheet(true);
    router.setParams({ add: undefined });
  }, [addParam]); // eslint-disable-line react-hooks/exhaustive-deps
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [alertData, setAlertData] = useState<{
    title: string; message: string;
    confirmLabel?: string; confirmDestructive?: boolean;
    onConfirm?: () => void;
  } | null>(null);

  // Reset to page 1 when search changes
  useEffect(() => { setPage(1); }, [search]);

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

  function closeSheet() {
    setShowSheet(false);
    setEditingTx(null);
  }

  function handleDelete(id: string, imported = false) {
    setAlertData({
      title: 'Delete Transaction',
      message: imported
        ? 'Are you sure? This cannot be undone.\n\nIf you import the same bank statement again, this transaction may come back.'
        : 'Are you sure? This cannot be undone.',
      confirmLabel: 'Delete',
      confirmDestructive: true,
      onConfirm: async () => {
        setDeletingId(id);
        try {
          const token = await getToken();
          await apiFetch(`/transactions/${id}`, token!, { method: 'DELETE' });
          queryClient.invalidateQueries({ queryKey: ['transactions'] });
          queryClient.invalidateQueries({ queryKey: ['dashboard'] }); // summary/charts include this tx
          queryClient.invalidateQueries({ queryKey: ['tx-history'] }); // Velora Brain's history
          hSuccess();
          toast.show('Transaction deleted', { type: 'success' });
        } catch {
          setAlertData({ title: 'Error', message: 'Failed to delete transaction.' });
        } finally {
          setDeletingId(null);
        }
      },
    });
  }

  const params = new URLSearchParams({
    page: String(page),
    limit: '20',
    sortBy: 'date',
    sortOrder,
    ...(search && { search }),
    ...(type && { type }),
    ...(source && { source }),
  });

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['transactions', page, search, type, source, sortOrder],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<TransactionsResponse>(`/transactions?${params}`, token!);
    },
    staleTime: 2 * 60 * 1000,
  });

  // Categories needed for the sheet
  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<{ id: string; name: string; icon: string }[]>('/transactions/categories', token!);
    },
    staleTime: 10 * 60 * 1000,
  });

  // Banks — shown as a colour-coded strip with each bank's last-activity date.
  const { data: banks } = useQuery({
    queryKey: ['banks'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<BankStat[]>('/banks', token!);
    },
    staleTime: 2 * 60 * 1000,
  });

  function bankLastLabel(iso: string | null) {
    if (!iso) return 'none yet';
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <AddTransactionSheet
        visible={showSheet}
        editing={editingTx}
        initialType={newType}
        categories={categories ?? []}
        onClose={closeSheet}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['transactions'] });
          queryClient.invalidateQueries({ queryKey: ['dashboard'] }); // summary/charts include this tx
          queryClient.invalidateQueries({ queryKey: ['tx-history'] }); // Velora Brain's history
        }}
      />
      {/* Search bar */}
      <View style={styles.searchRow}>
        <Text style={styles.searchIcon}>🔍</Text>
        <TextInput
          value={searchInput}
          onChangeText={setSearchInput}
          placeholder="Search merchant..."
          style={styles.searchInput}
          placeholderTextColor={c.textFaint}
        />
        {searchInput.length > 0 && (
          <TouchableOpacity onPress={() => setSearchInput('')} style={styles.clearBtn}>
            <Text style={styles.clearBtnText}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filter row: type chips + sort toggle */}
      <View style={styles.filterRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chips}
          contentContainerStyle={{ gap: 8 }}
        >
          {(['', 'DEBIT', 'CREDIT', 'REFUND', 'INVESTMENT'] as const).map(t => (
            <TouchableOpacity
              key={t}
              onPress={() => { hSelect(); setType(t); setPage(1); }}
              style={[styles.chip, type === t && styles.chipActive]}
            >
              <Text style={[styles.chipText, type === t && styles.chipTextActive]}>
                {t === '' ? 'All' : t === 'DEBIT' ? 'Expenses' : t === 'CREDIT' ? 'Income' : t === 'REFUND' ? 'Refunds' : 'Investments'}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <TouchableOpacity
          onPress={() => setSortOrder(o => o === 'desc' ? 'asc' : 'desc')}
          style={styles.sortBtn}
        >
          <Text style={styles.sortBtnText}>
            {sortOrder === 'desc' ? '↓ Newest' : '↑ Oldest'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Source chips: where the transaction came from */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.sourceRow}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}
      >
        {([
          ['', 'All sources'],
          ['SMS', '📩 SMS'],
          ['MANUAL', '✍️ Manual'],
          ['STATEMENT', '📄 Statement'],
        ] as const).map(([value, label]) => (
          <TouchableOpacity
            key={value || 'any'}
            onPress={() => { hSelect(); setSource(value); setPage(1); }}
            style={[styles.chip, source === value && styles.chipActive]}
            accessibilityState={{ selected: source === value }}
          >
            <Text style={[styles.chipText, source === value && styles.chipTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Banks strip — colour + last-activity date per bank */}
      {banks && banks.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.bankStrip}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
        >
          {banks.map(b => {
            const col = bankColor(b.color);
            return (
              <View key={b.id} style={[styles.bankChip, { borderColor: col.base }]}>
                <View style={[styles.bankChipDot, { backgroundColor: col.base }]} />
                <View>
                  <Text style={styles.bankChipName}>{b.name}</Text>
                  <Text style={styles.bankChipMeta}>last {bankLastLabel(b.lastTransactionAt)} · {b.transactionCount}</Text>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      {/* Total count */}
      {data && (
        <Text style={styles.countText}>
          {data.meta.total} transaction{data.meta.total !== 1 ? 's' : ''}
          {search ? ` matching "${search}"` : ''}
        </Text>
      )}

      {isLoading ? (
        <SkeletonList count={7} />
      ) : (
        <FlatList
          ref={listRef}
          data={data?.data ?? []}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          renderItem={({ item: tx }) => (
            <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={() => openEdit(tx)}>
              {tx.bank && (
                <View style={[styles.bankStripe, { backgroundColor: bankColor(tx.bank.color).base }]} />
              )}
              <View style={[styles.iconBox,
                tx.type === 'CREDIT' ? styles.iconBoxCredit
                : tx.type === 'REFUND' ? styles.iconBoxRefund
                : tx.type === 'INVESTMENT' ? styles.iconBoxInvestment
                : styles.iconBoxDebit]}>
                <Text style={styles.icon}>{tx.type === 'REFUND' ? '↩️' : tx.type === 'INVESTMENT' ? '📊' : (tx.category?.icon ?? '📦')}</Text>
              </View>
              <View style={styles.rowBody}>
                <View style={styles.merchantRow}>
                  <Text style={styles.merchant} numberOfLines={1}>{tx.merchant}</Text>
                  {tx.type === 'INVESTMENT' && (
                    <View style={styles.investmentBadge}>
                      <Text style={styles.investmentBadgeText}>Investment</Text>
                    </View>
                  )}
                  {tx.type === 'REFUND' && (
                    <View style={styles.refundBadge}>
                      <Text style={styles.refundBadgeText}>Refund</Text>
                    </View>
                  )}
                  {tx.source === 'MANUAL' && (
                    <View style={styles.manualBadge}>
                      <Text style={styles.manualBadgeText}>Manual</Text>
                    </View>
                  )}
                  {tx.source === 'SMS' && (
                    <View style={styles.smsBadge}>
                      <Text style={styles.smsBadgeText}>SMS</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.meta}>
                  {tx.category?.name ?? 'Uncategorized'} · {formatDate(tx.date)}
                </Text>
                {tx.description ? (
                  <Text style={styles.note} numberOfLines={1}>💬 {tx.description}</Text>
                ) : null}
              </View>
              <View style={styles.amountCol}>
                <Text style={[styles.amount,
                  tx.type === 'CREDIT' ? styles.credit
                  : tx.type === 'REFUND' ? styles.refund
                  : tx.type === 'INVESTMENT' ? styles.investment
                  : null]}>
                  {tx.type === 'CREDIT' ? '+' : tx.type === 'REFUND' ? '↩' : tx.type === 'INVESTMENT' ? '→' : '-'}{formatINR(tx.amount)}
                </Text>
                <TouchableOpacity
                  onPress={() => handleDelete(tx.id, tx.source !== 'MANUAL')}
                  disabled={deletingId === tx.id}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel={`Delete ${tx.merchant}`}
                >
                  <Text style={styles.deleteBtn}>
                    {deletingId === tx.id ? '…' : '🗑️'}
                  </Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>📭</Text>
              <Text style={styles.emptyText}>No transactions found.</Text>
              {search ? <Text style={styles.emptyHint}>Try a different search term.</Text>
                : source === 'SMS' ? <Text style={styles.emptyHint}>No SMS transactions yet. Run More → Import → Sync Bank SMS once; after that they come in automatically.</Text>
                : null}
            </View>
          }
          ListFooterComponent={
            data && data.meta.totalPages > 1 ? (
              <View style={styles.pagination}>
                <TouchableOpacity
                  onPress={() => setPage(p => p - 1)}
                  disabled={page === 1}
                  style={[styles.pageBtn, page === 1 && styles.pageBtnDisabled]}
                >
                  <Text style={styles.pageBtnText}>← Previous</Text>
                </TouchableOpacity>
                <Text style={styles.pageInfo}>
                  Page {page} of {data.meta.totalPages}
                </Text>
                <TouchableOpacity
                  onPress={() => setPage(p => p + 1)}
                  disabled={page === data.meta.totalPages || isFetching}
                  style={[styles.pageBtn, page === data.meta.totalPages && styles.pageBtnDisabled]}
                >
                  <Text style={styles.pageBtnText}>Next →</Text>
                </TouchableOpacity>
              </View>
            ) : null
          }
        />
      )}

      {/* FAB — add transaction */}
      <TouchableOpacity style={styles.fab} onPress={openAdd}>
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>
      <AppAlert
        visible={!!alertData}
        title={alertData?.title ?? ''}
        message={alertData?.message ?? ''}
        confirmLabel={alertData?.confirmLabel}
        confirmDestructive={alertData?.confirmDestructive}
        onClose={() => setAlertData(null)}
        onConfirm={alertData?.onConfirm}
      />
    </SafeAreaView>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: 12,
    marginBottom: 8,
    backgroundColor: c.card,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: c.inputBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchIcon: { fontSize: 14, marginRight: 8 },
  searchInput: { flex: 1, fontSize: 14, color: c.text },
  clearBtn: { padding: 4 },
  clearBtnText: { color: c.textFaint, fontSize: 14 },

  filterRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 4 },
  chips: { flex: 1, flexShrink: 0 },
  // flexShrink 0: a horizontal ScrollView defaults to flexShrink 1, so the list
  // below could squash these rows to a fraction of their height.
  sourceRow: { flexGrow: 0, flexShrink: 0, marginBottom: 6 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 6, borderRadius: 99,
    backgroundColor: c.card, borderWidth: 1, borderColor: c.inputBorder,
  },
  chipActive: { backgroundColor: c.contrast, borderColor: c.contrast },
  chipText: { fontSize: 13, color: c.textMuted },
  chipTextActive: { color: c.contrastText },
  sortBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  sortBtnText: { fontSize: 12, color: c.textMuted, fontWeight: '500' },

  countText: { fontSize: 12, color: c.textFaint, paddingHorizontal: 16, paddingVertical: 4 },

  list: { paddingHorizontal: 12, paddingBottom: 20 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: c.card, borderRadius: 14, padding: 14, marginBottom: 8, gap: 12,
    shadowColor: '#000', shadowOpacity: 0.02, shadowRadius: 4, shadowOffset: { width: 0, height: 1 },
    overflow: 'hidden', // so the bank stripe follows the rounded corners
  },
  // Left colour stripe = which bank this transaction came from.
  bankStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },

  // Banks strip above the list.
  bankStrip: { marginBottom: 10, flexGrow: 0, flexShrink: 0 },
  bankChip: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8,
    backgroundColor: c.card,
  },
  bankChipDot: { width: 12, height: 12, borderRadius: 6 },
  bankChipName: { fontSize: 13, fontWeight: '700', color: c.text },
  bankChipMeta: { fontSize: 10, color: c.textFaint, marginTop: 1 },
  iconBox: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  iconBoxDebit: { backgroundColor: '#fef2f2' },
  iconBoxCredit: { backgroundColor: '#f0fdf4' },
  iconBoxRefund: { backgroundColor: '#f0fdfa' },
  iconBoxInvestment: { backgroundColor: '#eef2ff' },
  icon: { fontSize: 18 },
  rowBody: { flex: 1 },
  merchant: { fontSize: 14, fontWeight: '600', color: c.text },
  meta: { fontSize: 12, color: c.textFaint, marginTop: 2 },
  note: { fontSize: 11, color: c.textMuted, marginTop: 3, fontStyle: 'italic' },
  amountCol: { alignItems: 'flex-end' },
  amount: { fontSize: 14, fontWeight: '700', color: c.text },
  credit: { color: c.successDeep },
  refund: { color: '#0d9488' },
  investment: { color: c.primaryDeep },

  merchantRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  manualBadge: {
    backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ede9fe',
    borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1,
  },
  manualBadgeText: { fontSize: 10, color: c.violet, fontWeight: '600' },
  refundBadge: {
    backgroundColor: '#f0fdfa', borderWidth: 1, borderColor: '#ccfbf1',
    borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1,
  },
  refundBadgeText: { fontSize: 10, color: '#0d9488', fontWeight: '600' },
  smsBadge: {
    backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#dbeafe',
    borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1,
  },
  smsBadgeText: { fontSize: 10, color: '#2563eb', fontWeight: '600' },
  investmentBadge: {
    backgroundColor: '#eef2ff', borderWidth: 1, borderColor: '#e0e7ff',
    borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1,
  },
  investmentBadgeText: { fontSize: 10, color: c.primaryDeep, fontWeight: '600' },
  deleteBtn: { fontSize: 16, marginTop: 2 },

  fab: {
    position: 'absolute', bottom: 104, right: 20,
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center',
    shadowColor: c.primary, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 8, elevation: 6,
  },
  fabText: { color: c.onColor, fontSize: 26, lineHeight: 28, fontWeight: '300' },

  emptyContainer: { alignItems: 'center', paddingVertical: 48 },
  emptyIcon: { fontSize: 32, marginBottom: 8 },
  emptyText: { textAlign: 'center', color: c.textMuted, fontSize: 15, fontWeight: '600' },
  emptyHint: { textAlign: 'center', color: c.textFaint, fontSize: 13, marginTop: 4 },

  pagination: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16 },
  pageBtn: { paddingHorizontal: 16, paddingVertical: 8, backgroundColor: c.card, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder },
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { fontSize: 13, color: c.text },
  pageInfo: { fontSize: 13, color: c.textFaint },
});
