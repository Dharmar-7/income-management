import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput, Modal, KeyboardAvoidingView, Platform,
  StyleSheet, RefreshControl, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch } from '@/lib/api';
import AddRecurringSheet from '@/components/AddRecurringSheet';
import AppAlert from '@/components/AppAlert';
import TransactionPickerSheet, { type PickerTx } from '@/components/TransactionPickerSheet';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { hError, hSelect, hSuccess } from '@/lib/haptics';
import type { Theme } from '@/lib/theme';
import { useUndoDelete } from '@/hooks/useUndoDelete';
import ErrorState from '@/components/ErrorState';
import IconButton from '@/components/IconButton';
import { SkeletonList } from '@/components/Skeleton';

// ─── Types ──────────────────────────────────────────────────────────────────

type Frequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';
type TxType    = 'DEBIT' | 'CREDIT';

export interface RecurringItem {
  id: string;
  name: string;
  amount: number;          // fixed: the amount; varies: the estimate (last paid)
  variableAmount?: boolean;
  type: TxType;
  frequency: Frequency;
  dayOfMonth: number | null;
  dayOfWeek:  number | null;
  startDate:  string;
  nextDueDate: string;
  isActive:   boolean;
  note:       string | null;
  category:   { id: string; name: string; icon: string | null } | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0,
  }).format(n);
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDINAL = (n: number) => {
  const s = ['th','st','nd','rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};

function frequencyLabel(item: RecurringItem) {
  if (item.frequency === 'WEEKLY')  return `Every ${DAY_NAMES[item.dayOfWeek ?? 0]}`;
  if (item.frequency === 'MONTHLY') return `${ORDINAL(item.dayOfMonth ?? 1)} of month`;
  return 'Every year';
}

// Whole LOCAL days from today to the due day (negative = overdue), so a bill
// due today reads "Due today" all day rather than turning overdue at midnight UTC.
function dayDiff(dateStr: string) {
  const d = new Date(dateStr);
  const due = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((due - today) / 86400000);
}

function daysUntil(dateStr: string) {
  const diff = dayDiff(dateStr);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff < 0)   return `Overdue ${Math.abs(diff)}d`;
  return `In ${diff}d`;
}

function urgencyColor(dateStr: string, c: Theme) {
  const diff = dayDiff(dateStr);
  if (diff < 0)  return c.danger;
  if (diff <= 3) return c.orange;
  return c.textMuted;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function RecurringScreen() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const { theme: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const toast = useToast();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringItem | null>(null);
  const [payingItem, setPayingItem] = useState<RecurringItem | null>(null);
  // "How much was it this time?" for a bill whose amount varies.
  const [asking, setAsking] = useState<RecurringItem | null>(null);
  const [askAmount, setAskAmount] = useState('');
  const [askError, setAskError] = useState('');
  // Bills being marked paid right now — their button is disabled so a second
  // tap can't record the same payment twice.
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [alertData, setAlertData] = useState<{
    title: string; message: string; icon?: string;
    confirmLabel?: string; confirmDestructive?: boolean;
    onConfirm?: () => void;
  } | null>(null);

  const { data, isLoading, isError, isRefetching, refetch } = useQuery<RecurringItem[]>({
    queryKey: ['recurring'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch('/recurring', token!);
    },
  });

  function invalidatePay() {
    qc.invalidateQueries({ queryKey: ['recurring'] });
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  }

  function showPayResult(item: RecurringItem, linkResult?: { transactionId: string | null; autoCreated: boolean }, paidAmount?: number) {
    hSuccess();
    const linked = linkResult && linkResult.transactionId && !linkResult.autoCreated;
    const next = item.variableAmount && paidAmount != null ? ` · next estimate ${formatINR(paidAmount)}` : '';
    const verb = item.type === 'CREDIT' ? 'received' : 'paid';
    toast.show((linked
      ? `${item.name} marked ${verb} · linked to your bank transaction`
      : `${item.name} marked ${verb} · recorded as a new transaction`) + next, { duration: 3500 });
  }

  async function pay(item: RecurringItem, transactionId?: string | null, amount?: number) {
    if (busyIds.has(item.id)) return;
    setBusyIds(b => new Set(b).add(item.id));
    try {
      const token = await getToken();
      const res = await apiFetch<{ linkResult?: { transactionId: string | null; autoCreated: boolean }; paidAmount?: number }>(
        `/recurring/${item.id}/pay`, token!,
        { method: 'POST', body: JSON.stringify(transactionId ? { transactionId } : amount != null ? { amount } : {}) },
      );
      invalidatePay();
      showPayResult(item, res.linkResult, res.paidAmount);
    } catch (e: any) {
      hError();
      setAlertData({ title: 'Couldn’t mark it paid', icon: '⚠️', message: e?.message ?? 'Please try again.' });
    } finally {
      setBusyIds(b => { const n = new Set(b); n.delete(item.id); return n; });
    }
  }

  function submitAsk() {
    if (!asking) return;
    const amt = parseFloat(askAmount);
    if (isNaN(amt) || amt <= 0) { setAskError('Enter a valid amount.'); return; }
    const item = asking;
    setAsking(null);
    pay(item, null, amt);
  }

  // Opens the transaction picker so the user links this bill to its bank debit
  // (or skips to record it separately). Picking / skipping marks it paid.
  function handlePay(item: RecurringItem) {
    if (busyIds.has(item.id)) return;
    setPayingItem(item);
  }

  // Delete with Undo: hidden at once, deleted on the server when the Undo window closes.
  const { hidden, remove } = useUndoDelete<RecurringItem>({
    describe: i => i.name,
    commit: async item => {
      const token = await getToken();
      await apiFetch(`/recurring/${item.id}`, token!, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: ['recurring'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const items = (data ?? []).filter(i => !hidden.has(i.id));
  const monthly = items.filter(i => i.type === 'DEBIT' && i.frequency === 'MONTHLY');
  const totalMonthly = monthly.reduce((s, i) => s + i.amount, 0);
  const hasEstimates = monthly.some(i => i.variableAmount);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['left', 'right']}>
      <ScrollView
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={isRefetching && !isLoading} onRefresh={refetch} tintColor={c.textMuted} />}
      >
        {isLoading ? <SkeletonList count={4} /> : isError && !data ? (
          <ErrorState what="your recurring bills" onRetry={refetch} />
        ) : (<>
        {/* Summary card */}
        <View style={s.summaryCard}>
          <Text style={s.summaryLabel}>Monthly Recurring Bills</Text>
          <Text style={s.summaryAmount}>{formatINR(totalMonthly)}</Text>
          <Text style={s.summaryCount}>
            {items.length} item{items.length !== 1 ? 's' : ''}{hasEstimates ? ' · includes estimates' : ''}
          </Text>
        </View>

        {/* Items */}
        {items.length === 0 ? (
          <View style={s.emptyWrap}>
            <Text style={s.emptyIcon}>🔄</Text>
            <Text style={s.emptyTitle}>No recurring transactions</Text>
            <Text style={s.emptyBody}>Add bills, subscriptions and rent that repeat on a schedule.</Text>
          </View>
        ) : (
          items.map(item => { const busy = busyIds.has(item.id); return (
            <TouchableOpacity
              key={item.id}
              style={s.card}
              onPress={() => { setEditing(item); setSheetOpen(true); }}
              activeOpacity={0.75}
            >
              <View style={s.cardRow}>
                <View style={s.cardLeft}>
                  <Text style={s.cardIcon}>{item.category?.icon ?? (item.type === 'CREDIT' ? '💵' : '📅')}</Text>
                  <View>
                    <Text style={s.cardName}>{item.name}</Text>
                    <Text style={s.cardFreq}>{frequencyLabel(item)}</Text>
                    {item.category && <Text style={s.cardCat}>{item.category.name}</Text>}
                  </View>
                </View>
                <View style={s.cardRight}>
                  <Text style={[s.cardAmount, item.type === 'CREDIT' ? s.credit : s.debit]}>
                    {item.type === 'CREDIT' ? '+' : '-'}{item.variableAmount ? '≈' : ''}{formatINR(item.amount)}
                  </Text>
                  {item.variableAmount && <Text style={s.varies}>〰 varies</Text>}
                  <Text style={[s.cardDue, { color: urgencyColor(item.nextDueDate, c) }]}>
                    {daysUntil(item.nextDueDate)}
                  </Text>
                </View>
              </View>

              <View style={s.cardActions}>
                <TouchableOpacity
                  style={[s.actionBtn, s.payBtn, busy && { opacity: 0.6 }]}
                  onPress={() => { hSelect(); handlePay(item); }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={busy ? `Recording ${item.name}` : `Mark ${item.name} paid`}
                >
                  {busy ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <ActivityIndicator size="small" color={c.primary} />
                      <Text style={s.payBtnText}>Recording…</Text>
                    </View>
                  ) : (
                    <Text style={s.payBtnText}>✓ Mark Paid</Text>
                  )}
                </TouchableOpacity>
                <IconButton
                  icon="🗑"
                  label={`Delete ${item.name}`}
                  size={16}
                  style={s.deleteBtn}
                  onPress={() => { hSelect(); remove(item); }}
                />
              </View>
            </TouchableOpacity>
          ); })
        )}
        </>)}
      </ScrollView>

      {/* FAB */}
      <TouchableOpacity
        style={s.fab}
        onPress={() => { setEditing(null); setSheetOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel="Add recurring bill"
      >
        <Text style={s.fabText}>＋</Text>
      </TouchableOpacity>

      <AddRecurringSheet
        visible={sheetOpen}
        editing={editing}
        onClose={() => { setSheetOpen(false); setEditing(null); }}
        onSaved={() => {
          setSheetOpen(false);
          setEditing(null);
          qc.invalidateQueries({ queryKey: ['recurring'] });
        }}
      />

      {alertData && (
        <AppAlert
          visible
          title={alertData.title}
          message={alertData.message}
          icon={alertData.icon}
          confirmLabel={alertData.confirmLabel}
          confirmDestructive={alertData.confirmDestructive}
          onClose={() => setAlertData(null)}
          onConfirm={alertData.onConfirm}
        />
      )}

      {payingItem && (
        <TransactionPickerSheet
          visible
          // A varying bill won't match to the rupee, so don't pin "same amount" ones.
          suggestAmount={payingItem.variableAmount ? undefined : payingItem.amount}
          type={payingItem.type}
          title="Mark paid — link a transaction"
          subtitle={`${payingItem.variableAmount ? '≈' : ''}${formatINR(payingItem.amount)} · ${payingItem.name}${payingItem.variableAmount ? ' · amount varies' : ''}`}
          onClose={() => setPayingItem(null)}
          onPick={async (tx: PickerTx | null) => {
            const item = payingItem;
            setPayingItem(null);
            // Recording without a bank link: ask a varying bill for this time's amount.
            if (!tx && item.variableAmount) {
              setAskAmount(String(item.amount));
              setAskError('');
              setAsking(item);
              return;
            }
            await pay(item, tx?.id ?? null);
          }}
        />
      )}

      <Modal visible={!!asking} transparent animationType="fade" onRequestClose={() => setAsking(null)}>
        <KeyboardAvoidingView style={s.askOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={s.askCard}>
            <Text style={s.askTitle}>How much was {asking?.name} this time?</Text>
            <Text style={s.askSub}>Last time it was {asking ? formatINR(asking.amount) : ''}.</Text>
            <TextInput
              style={s.askInput}
              value={askAmount}
              onChangeText={t => { setAskAmount(t); setAskError(''); }}
              keyboardType="decimal-pad"
              autoFocus
              selectTextOnFocus
              placeholder="0"
              placeholderTextColor={c.textMuted}
              accessibilityLabel="Amount this time"
              onSubmitEditing={submitAsk}
            />
            <Text style={s.askHint}>This becomes the estimate for next time.</Text>
            {askError ? <Text style={s.askError}>{askError}</Text> : null}
            <View style={s.askRow}>
              <TouchableOpacity style={s.askCancel} onPress={() => setAsking(null)}>
                <Text style={s.askCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.askSave} onPress={submitAsk}>
                <Text style={s.askSaveText}>Mark {asking?.type === 'CREDIT' ? 'received' : 'paid'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

function makeStyles(c: Theme) {
  return StyleSheet.create({
    scroll: { padding: 16, gap: 12, paddingBottom: 88 },

    summaryCard: {
      backgroundColor: c.primary,
      borderRadius: 16,
      padding: 20,
      marginBottom: 4,
      alignItems: 'center',
    },
    summaryLabel:  { color: c.onColor, opacity: 0.85, fontSize: 13, fontWeight: '500' },
    summaryAmount: { color: c.onColor, fontSize: 28, fontWeight: '800', marginVertical: 4 },
    summaryCount:  { color: c.onColor, opacity: 0.75, fontSize: 12 },

    emptyWrap:  { alignItems: 'center', paddingTop: 60, gap: 10 },
    emptyIcon:  { fontSize: 48 },
    emptyTitle: { color: c.text, fontSize: 17, fontWeight: '700' },
    emptyBody:  { color: c.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: 32 },

    card: {
      backgroundColor: c.card,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: c.border,
    },
    cardRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    cardLeft:  { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
    cardIcon:  { fontSize: 26 },
    cardName:  { color: c.text, fontSize: 15, fontWeight: '700' },
    cardFreq:  { color: c.textMuted, fontSize: 12, marginTop: 2 },
    cardCat:   { color: c.primary, fontSize: 11, marginTop: 2, fontWeight: '600' },
    cardRight: { alignItems: 'flex-end' },
    cardAmount:{ fontSize: 16, fontWeight: '700' },
    cardDue:   { fontSize: 12, marginTop: 3, fontWeight: '600' },
    varies:    { fontSize: 11, marginTop: 2, fontWeight: '700', color: c.primary },

    askOverlay: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: c.overlay },
    askCard:    { backgroundColor: c.card, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: c.border },
    askTitle:   { color: c.text, fontSize: 17, fontWeight: '800' },
    askSub:     { color: c.textMuted, fontSize: 13, marginTop: 4 },
    askInput:   {
      backgroundColor: c.bg, borderWidth: 1, borderColor: c.border, borderRadius: 12,
      padding: 12, color: c.text, fontSize: 20, fontWeight: '700', marginTop: 14,
    },
    askHint:    { color: c.textMuted, fontSize: 12, marginTop: 6 },
    askError:   { color: c.danger, fontSize: 13, marginTop: 6 },
    askRow:     { flexDirection: 'row', gap: 10, marginTop: 18 },
    askCancel:  { flex: 1, padding: 13, borderRadius: 12, alignItems: 'center', backgroundColor: c.bg, borderWidth: 1, borderColor: c.border },
    askCancelText: { color: c.textMuted, fontSize: 15, fontWeight: '700' },
    askSave:    { flex: 2, padding: 13, borderRadius: 12, alignItems: 'center', backgroundColor: c.primary },
    askSaveText: { color: c.onColor, fontSize: 15, fontWeight: '800' },
    credit:    { color: c.success },
    debit:     { color: c.text },

    cardActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
    actionBtn:   { borderRadius: 8, paddingVertical: 7, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
    payBtn:      { flex: 1, backgroundColor: c.primary + '1f', borderWidth: 1, borderColor: c.primary + '4d' },
    payBtnText:  { color: c.primary, fontSize: 13, fontWeight: '700' },
    deleteBtn:   { borderRadius: 8, backgroundColor: c.danger + '14', borderWidth: 1, borderColor: c.danger + '33' },

    fab: {
      position: 'absolute',
      right: 20, bottom: 20,
      width: 56, height: 56,
      borderRadius: 28,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 8,
      shadowColor: c.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.45,
      shadowRadius: 10,
    },
    fabText: { color: c.onColor, fontSize: 26, lineHeight: 30 },
  });
}
