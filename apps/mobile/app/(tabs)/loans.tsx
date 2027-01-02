import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import {
  View, Text, ScrollView, TouchableOpacity,
  StyleSheet, RefreshControl, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch } from '@/lib/api';
import AddLoanSheet from '@/components/AddLoanSheet';
import TransactionPickerSheet, { type PickerTx } from '@/components/TransactionPickerSheet';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { useToast } from '@/context/ToastContext';
import { hError, hSuccess } from '@/lib/haptics';
import { useUndoDelete } from '@/hooks/useUndoDelete';
import ErrorState from '@/components/ErrorState';
import IconButton from '@/components/IconButton';
import { SkeletonList } from '@/components/Skeleton';

// ─── Types ──────────────────────────────────────────────────────────────────

export type LoanType =
  | 'HOME_LOAN' | 'CAR_LOAN' | 'PERSONAL_LOAN'
  | 'EDUCATION_LOAN' | 'TWO_WHEELER_LOAN' | 'CREDIT_CARD_EMI' | 'OTHER';

export interface LoanItem {
  id: string;
  name: string;
  loanType: LoanType;
  lender: string;
  principalAmount: number;
  interestRate: number;
  tenure: number;
  emiAmount: number;
  emiDay: number;
  startDate: string;
  isActive: boolean;
  note: string | null;
  // enriched
  paidEmis: number;
  remainingEmis: number;
  outstandingBalance: number;
  totalPaid: number;
  progressPercent: number;
  nextEmiDate: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0,
  }).format(n);
}

const LOAN_META: Record<LoanType, { label: string; icon: string }> = {
  HOME_LOAN:        { label: 'Home Loan',       icon: '🏠' },
  CAR_LOAN:         { label: 'Car Loan',         icon: '🚗' },
  PERSONAL_LOAN:    { label: 'Personal Loan',    icon: '💼' },
  EDUCATION_LOAN:   { label: 'Education Loan',   icon: '🎓' },
  TWO_WHEELER_LOAN: { label: '2-Wheeler Loan',   icon: '🏍️' },
  CREDIT_CARD_EMI:  { label: 'Credit Card EMI',  icon: '💳' },
  OTHER:            { label: 'Other',            icon: '📋' },
};

// Whole LOCAL days from today to the EMI's due day (negative = overdue), so an
// EMI due today is "Due today", not overdue from the morning of its due day.
function emiDayDiff(dateStr: string) {
  const d = new Date(dateStr);
  const due = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((due - today) / 86400000);
}

function daysUntilEmi(dateStr: string) {
  const diff = emiDayDiff(dateStr);
  if (diff === 0) return 'Due today!';
  if (diff === 1) return 'Due tomorrow';
  if (diff < 0)   return `Overdue ${Math.abs(diff)}d`;
  return `In ${diff}d`;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function LoansScreen() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const { theme: c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const toast = useToast();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<LoanItem | null>(null);
  const [payingLoan, setPayingLoan] = useState<LoanItem | null>(null);
  // Loans whose EMI is being recorded right now — their Pay button is disabled
  // so a second tap can't record the same EMI twice.
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  const { data, isLoading, isError, isRefetching, refetch } = useQuery<LoanItem[]>({
    queryKey: ['loans'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch('/loans', token!);
    },
  });

  function invalidatePay() {
    qc.invalidateQueries({ queryKey: ['loans'] });
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  }

  // Show what happened after paying so the user knows it wasn't double-counted.
  function showPayResult(loan: LoanItem, linkResult?: { transactionId: string | null; autoCreated: boolean }) {
    const linked = linkResult && linkResult.transactionId && !linkResult.autoCreated;
    hSuccess();
    toast.show(linked
      ? `${loan.name} EMI linked to your bank transaction — no duplicate`
      : `${loan.name} EMI recorded as a new transaction`, { duration: 3500 });
  }

  async function payEmi(loan: LoanItem, transactionId?: string | null) {
    if (busyIds.has(loan.id)) return;
    setBusyIds(b => new Set(b).add(loan.id));
    try {
      const token = await getToken();
      const res = await apiFetch<{ linkResult?: { transactionId: string | null; autoCreated: boolean } }>(
        `/loans/${loan.id}/pay`, token!,
        { method: 'POST', body: JSON.stringify(transactionId ? { transactionId } : {}) },
      );
      invalidatePay();
      showPayResult(loan, res.linkResult);
    } catch {
      hError();
      toast.show(`Couldn’t record the ${loan.name} EMI — try again`, { type: 'error' });
    } finally {
      setBusyIds(b => { const n = new Set(b); n.delete(loan.id); return n; });
    }
  }

  // Opens the transaction picker so the user links this EMI to its bank debit
  // (or skips to record it separately). Picking / skipping completes the payment.
  function handlePayEmi(loan: LoanItem) {
    setPayingLoan(loan);
  }

  // Delete with Undo: the loan disappears at once and is only deleted on the
  // server when the Undo window closes.
  const { hidden, remove } = useUndoDelete<LoanItem>({
    describe: l => l.name,
    commit: async loan => {
      const token = await getToken();
      await apiFetch(`/loans/${loan.id}`, token!, { method: 'DELETE' });
      qc.invalidateQueries({ queryKey: ['loans'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  function handleDelete(loan: LoanItem) {
    remove(loan);
  }

  const loans = (data ?? []).filter(l => !hidden.has(l.id));
  const activeLoans = loans.filter(l => l.isActive);
  const totalOutstanding = activeLoans.reduce((s, l) => s + l.outstandingBalance, 0);
  const totalMonthlyEmi  = activeLoans.reduce((s, l) => s + l.emiAmount, 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['left', 'right']}>
      <ScrollView
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={isRefetching && !isLoading} onRefresh={refetch} tintColor={c.textMuted} />}
      >
        {isLoading ? <SkeletonList count={3} /> : isError && !data ? (
          <ErrorState what="your loans" onRetry={refetch} />
        ) : (<>
        {/* Summary cards */}
        {loans.length > 0 && (
          <View style={s.summaryRow}>
            <View style={[s.summaryCard, { backgroundColor: c.danger }]}>
              <Text style={s.summaryLabel}>Outstanding</Text>
              <Text style={s.summaryAmount}>{formatINR(totalOutstanding)}</Text>
            </View>
            <View style={[s.summaryCard, { backgroundColor: c.primary }]}>
              <Text style={s.summaryLabel}>Monthly EMI</Text>
              <Text style={s.summaryAmount}>{formatINR(totalMonthlyEmi)}</Text>
            </View>
          </View>
        )}

        {/* Loan cards */}
        {loans.length === 0 ? (
          <View style={s.emptyWrap}>
            <Text style={s.emptyIcon}>🏦</Text>
            <Text style={s.emptyTitle}>No loans tracked</Text>
            <Text style={s.emptyBody}>Track your home loan, car loan, or any EMI to stay on top of repayments.</Text>
          </View>
        ) : (
          loans.map(loan => {
            const meta = LOAN_META[loan.loanType];
            const dueLabel = daysUntilEmi(loan.nextEmiDate);
            const isOverdue = emiDayDiff(loan.nextEmiDate) < 0;
            const busy = busyIds.has(loan.id);
            return (
              <TouchableOpacity
                key={loan.id}
                style={[s.card, !loan.isActive && s.cardClosed]}
                onPress={() => { setEditing(loan); setSheetOpen(true); }}
                activeOpacity={0.75}
              >
                {/* Header */}
                <View style={s.cardHeader}>
                  <View style={s.cardTitleRow}>
                    <Text style={s.cardIcon}>{meta.icon}</Text>
                    <View>
                      <Text style={s.cardName}>{loan.name}</Text>
                      <Text style={s.cardLender}>{meta.label} • {loan.lender}</Text>
                    </View>
                  </View>
                  {!loan.isActive && (
                    <View style={s.closedBadge}><Text style={s.closedText}>Closed</Text></View>
                  )}
                </View>

                {/* Progress bar */}
                <View style={s.progressWrap}>
                  <View style={[s.progressBar, { width: `${Math.min(loan.progressPercent, 100)}%` as any }]} />
                </View>
                <View style={s.progressLabels}>
                  <Text style={s.progressText}>{loan.paidEmis}/{loan.tenure} EMIs paid ({loan.progressPercent}%)</Text>
                  <Text style={s.progressText}>{loan.remainingEmis} remaining</Text>
                </View>

                {/* Stats */}
                <View style={s.statsRow}>
                  <View style={s.stat}>
                    <Text style={s.statLabel}>EMI</Text>
                    <Text style={s.statValue}>{formatINR(loan.emiAmount)}</Text>
                  </View>
                  <View style={s.stat}>
                    <Text style={s.statLabel}>Outstanding</Text>
                    <Text style={[s.statValue, { color: c.danger }]}>{formatINR(loan.outstandingBalance)}</Text>
                  </View>
                  <View style={s.stat}>
                    <Text style={s.statLabel}>Next EMI</Text>
                    <Text style={[s.statValue, { color: isOverdue ? c.danger : c.text }]}>{dueLabel}</Text>
                  </View>
                </View>

                {/* Actions */}
                {loan.isActive && (
                  <View style={s.cardActions}>
                    <TouchableOpacity
                      style={[s.actionBtn, s.payBtn, busy && { opacity: 0.6 }]}
                      onPress={() => handlePayEmi(loan)}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={busy ? `Recording ${loan.name} EMI` : `Pay ${loan.name} EMI`}
                    >
                      {busy ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <ActivityIndicator size="small" color={c.primary} />
                          <Text style={s.payBtnText}>Recording…</Text>
                        </View>
                      ) : (
                        <Text style={s.payBtnText}>💳 Pay EMI</Text>
                      )}
                    </TouchableOpacity>
                    <IconButton
                      icon="🗑"
                      label={`Delete ${loan.name}`}
                      size={16}
                      style={s.deleteBtn}
                      onPress={() => handleDelete(loan)}
                    />
                  </View>
                )}
              </TouchableOpacity>
            );
          })
        )}
        </>)}
      </ScrollView>

      {/* FAB */}
      <TouchableOpacity
        style={s.fab}
        onPress={() => { setEditing(null); setSheetOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel="Add loan"
      >
        <Text style={s.fabText}>＋</Text>
      </TouchableOpacity>

      <AddLoanSheet
        visible={sheetOpen}
        editing={editing}
        onClose={() => { setSheetOpen(false); setEditing(null); }}
        onSaved={() => {
          setSheetOpen(false);
          setEditing(null);
          qc.invalidateQueries({ queryKey: ['loans'] });
        }}
      />

      {payingLoan && (
        <TransactionPickerSheet
          visible
          suggestAmount={payingLoan.emiAmount}
          type="DEBIT"
          title="Pay EMI — link a transaction"
          subtitle={`${formatINR(payingLoan.emiAmount)} · ${payingLoan.name}`}
          onClose={() => setPayingLoan(null)}
          onPick={async (tx: PickerTx | null) => {
            const loan = payingLoan;
            setPayingLoan(null);
            await payEmi(loan, tx?.id ?? null); // its card shows "Recording…" until done
          }}
        />
      )}
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

function makeStyles(c: Theme) {
  return StyleSheet.create({
    scroll: { padding: 16, gap: 12, paddingBottom: 88 },

    summaryRow: { flexDirection: 'row', gap: 10, marginBottom: 4 },
    summaryCard: {
      flex: 1,
      borderRadius: 14,
      padding: 16,
      alignItems: 'center',
    },
    summaryLabel:  { color: c.onColor, opacity: 0.85, fontSize: 12, fontWeight: '500' },
    summaryAmount: { color: c.onColor, fontSize: 20, fontWeight: '800', marginTop: 4 },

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
      gap: 10,
    },
    cardClosed: { opacity: 0.6 },
    cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    cardIcon:  { fontSize: 26 },
    cardName:  { color: c.text, fontSize: 15, fontWeight: '700' },
    cardLender:{ color: c.textMuted, fontSize: 12, marginTop: 2 },
    closedBadge: { backgroundColor: c.success + '1f', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: c.success + '4d' },
    closedText:  { color: c.success, fontSize: 11, fontWeight: '700' },

    progressWrap: { height: 6, backgroundColor: c.border, borderRadius: 3, overflow: 'hidden' },
    progressBar:  { height: '100%', backgroundColor: c.primary, borderRadius: 3 },
    progressLabels: { flexDirection: 'row', justifyContent: 'space-between' },
    progressText: { color: c.textMuted, fontSize: 11 },

    statsRow: { flexDirection: 'row', gap: 6 },
    stat: {
      flex: 1,
      backgroundColor: c.bg,
      borderRadius: 10,
      padding: 10,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: c.border,
    },
    statLabel: { color: c.textMuted, fontSize: 11, fontWeight: '600', marginBottom: 3 },
    statValue: { color: c.text, fontSize: 13, fontWeight: '700' },

    cardActions: { flexDirection: 'row', gap: 8 },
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
