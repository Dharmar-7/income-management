import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@clerk/clerk-expo';
import { apiFetch } from '@/lib/api';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import AppAlert from '@/components/AppAlert';
import DatePickerField from '@/components/DatePickerField';
import TransactionLinkField from '@/components/TransactionLinkField';
import type { PickerTx } from '@/components/TransactionPickerSheet';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import IconButton from '@/components/IconButton';
import { useDiscardGuard } from '@/lib/useDiscardGuard';
import { useSheetDrag } from '@/lib/useSheetDrag';
import { hSuccess, hError } from '@/lib/haptics';
import { dayKey } from '@income/core/txView';

// ─── Types ─────────────────────────────────────────────────────────────────────

type SavingType =
  | 'POST_OFFICE' | 'FIXED_DEPOSIT' | 'RECURRING_DEPOSIT'
  | 'STOCKS' | 'MUTUAL_FUNDS' | 'GOLD' | 'EPF' | 'NPS' | 'OTHER';

interface InvestmentPlatform {
  id: string;
  name: string;
  balance: number;
}

// The fields the form needs to pre-fill when editing an existing investment.
export interface EditingSaving {
  id: string;
  name: string;
  type: SavingType;
  investedAmount: number;
  charges: number;
  currentValue: number;
  sipAmount: number | null;
  startDate: string;
  maturityDate: string | null;
  platformId: string; // '' when standalone
  note: string | null;
}

type SheetMode = 'platform' | 'saving';

interface Props {
  visible: boolean;
  mode: SheetMode;
  platforms: InvestmentPlatform[];
  onClose: () => void;
  onSuccess: () => void;
  // When set (and mode is 'saving'), the sheet edits this investment.
  editing?: EditingSaving | null;
}

// ─── Constants ──────────────────────────────────────────────────────────────────

const SAVING_TYPES: { value: SavingType; label: string; icon: string }[] = [
  { value: 'POST_OFFICE',       label: 'Post Office',    icon: '📮' },
  { value: 'FIXED_DEPOSIT',     label: 'Fixed Deposit',  icon: '🏦' },
  { value: 'RECURRING_DEPOSIT', label: 'RD',             icon: '📅' },
  { value: 'MUTUAL_FUNDS',      label: 'Mutual Funds',   icon: '📈' },
  { value: 'STOCKS',            label: 'Stocks',          icon: '💹' },
  { value: 'GOLD',              label: 'Gold',            icon: '🥇' },
  { value: 'EPF',               label: 'EPF',             icon: '🏢' },
  { value: 'NPS',               label: 'NPS',             icon: '🛡️' },
  { value: 'OTHER',             label: 'Other',           icon: '📦' },
];

// Today as a local calendar day (toISOString() is UTC: yesterday before 5:30 am IST).
function todayISO() {
  return dayKey(new Date());
}

// Forms tell the sheet whether they hold unsaved input (for the discard prompt).
// Cleared when the form unmounts (sheet closed).
// onDirtyChange must be stable (the sheet passes a state setter).
function useReportDirty(dirty: boolean, onDirtyChange: (d: boolean) => void) {
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
}

function formatINR(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0,
  }).format(n);
}

// ─── Add Platform Form ──────────────────────────────────────────────────────────

function AddPlatformForm({ onClose, onSuccess, onDirtyChange }: { onClose: () => void; onSuccess: () => void; onDirtyChange: (d: boolean) => void }) {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { getToken } = useAuth();
  const [alertInfo, setAlertInfo] = useState<{ title: string; message: string } | null>(null);
  const [name, setName] = useState('');
  const [totalAdded, setTotalAdded] = useState('');
  const [note, setNote] = useState('');
  const [linkedTx, setLinkedTx] = useState<PickerTx | null>(null);
  const [loading, setLoading] = useState(false);
  const [tried, setTried] = useState(false); // Save tapped → inline hints
  const amountRef = useRef<TextInput>(null);
  const noteRef = useRef<TextInput>(null);

  // Opens blank, so "dirty" = anything typed or linked.
  useReportDirty(!loading && (!!name || !!totalAdded || !!note || !!linkedTx), onDirtyChange);

  const amount = parseFloat(totalAdded);
  const nameError = name.trim() ? '' : 'Enter the platform name';
  const amountError = !totalAdded.trim() ? 'Enter the amount'
    : isNaN(amount) || amount <= 0 ? 'Enter an amount above ₹0' : '';

  async function handleSubmit() {
    if (nameError || amountError) {
      setTried(true);
      hError();
      return;
    }
    setLoading(true);
    try {
      const token = await getToken();
      await apiFetch('/savings/platforms', token!, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          totalAdded: amount,
          note: note.trim() || undefined,
          transactionId: linkedTx?.id, // the bank→wallet transfer → INVESTMENT
        }),
      });
      hSuccess();
      onSuccess();
      onClose();
    } catch (err: any) {
      setAlertInfo({ title: 'Error', message: err.message ?? 'Failed to add platform.' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: 24 }}
    >
      <Text style={styles.hint}>
        A platform is your in-app wallet (e.g. Groww, Zerodha). Add the total amount you've transferred into it.
      </Text>

      <View style={styles.field}>
        <Text style={styles.label}>Platform Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g. Groww, Zerodha, Post Office"
          placeholderTextColor={c.textFaint}
          style={[styles.input, tried && !!nameError && styles.inputError]}
          maxLength={100}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => amountRef.current?.focus()}
        />
        {tried && !!nameError && <Text style={styles.errorHint}>{nameError}</Text>}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Total Transferred In (₹)</Text>
        <TextInput
          ref={amountRef}
          value={totalAdded}
          onChangeText={setTotalAdded}
          placeholder="e.g. 5000"
          placeholderTextColor={c.textFaint}
          keyboardType="decimal-pad"
          style={[styles.input, tried && !!amountError && styles.inputError]}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => noteRef.current?.focus()}
        />
        {tried && !!amountError && <Text style={styles.errorHint}>{amountError}</Text>}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Note <Text style={{ color: c.textFaint }}>(optional)</Text></Text>
        <TextInput
          ref={noteRef}
          returnKeyType="done"
          value={note}
          onChangeText={setNote}
          placeholder="e.g. Primary brokerage"
          placeholderTextColor={c.textFaint}
          style={styles.input}
          maxLength={300}
        />
      </View>

      <TransactionLinkField
        label="Link bank transfer (optional)"
        value={linkedTx}
        onChange={setLinkedTx}
        suggestAmount={parseFloat(totalAdded) || undefined}
        type="DEBIT"
        pickerTitle="Link the bank transfer"
        pickerSubtitle="Money you moved from your bank into this wallet"
        helpText="Pick the bank debit that funded this — it'll count as an investment, not an expense."
      />

      <TouchableOpacity
        style={[styles.submitBtn, (loading || !!nameError || !!amountError) && { opacity: 0.5 }]}
        onPress={handleSubmit}
        disabled={loading}
      >
        {loading
          ? <ActivityIndicator color={c.onColor} />
          : <Text style={styles.submitText}>Add Platform</Text>
        }
      </TouchableOpacity>
    </ScrollView>

    <AppAlert
      visible={alertInfo !== null}
      title={alertInfo?.title ?? ''}
      message={alertInfo?.message ?? ''}
      onClose={() => setAlertInfo(null)}
    />
    </>
  );
}

// ─── Add Saving Form ────────────────────────────────────────────────────────────

function AddSavingForm({ platforms, editing, onClose, onSuccess, onDirtyChange }: { platforms: InvestmentPlatform[]; editing?: EditingSaving | null; onClose: () => void; onSuccess: () => void; onDirtyChange: (d: boolean) => void }) {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { getToken } = useAuth();
  const isEdit = !!editing;
  const [alertInfo, setAlertInfo] = useState<{ title: string; message: string } | null>(null);
  // The form mounts fresh each time the sheet opens, so seeding state from the
  // `editing` prop here is enough — no effect needed.
  const [savingType, setSavingType] = useState<SavingType>(editing?.type ?? 'MUTUAL_FUNDS');
  const [name, setName] = useState(editing?.name ?? '');
  const [investedAmount, setInvestedAmount] = useState(editing ? String(editing.investedAmount) : '');
  const [charges, setCharges] = useState(editing ? String(editing.charges) : '0');
  const [currentValue, setCurrentValue] = useState(editing ? String(editing.currentValue) : '');
  const [sipAmount, setSipAmount] = useState(editing?.sipAmount ? String(editing.sipAmount) : '');
  const [startDate, setStartDate] = useState(editing ? dayKey(new Date(editing.startDate)) : todayISO());
  const [maturityDate, setMaturityDate] = useState(editing?.maturityDate ? dayKey(new Date(editing.maturityDate)) : '');
  const [platformId, setPlatformId] = useState(editing?.platformId ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [linkedTx, setLinkedTx] = useState<PickerTx | null>(null);
  const [loading, setLoading] = useState(false);

  // A bank link only applies to a brand-new standalone investment (money straight
  // from the bank). Wallet-funded buys draw down the platform balance instead.
  const showLinkField = !isEdit && !platformId;

  const [tried, setTried] = useState(false); // Save tapped → inline hints
  const investedRef = useRef<TextInput>(null);
  const chargesRef = useRef<TextInput>(null);
  const currentRef = useRef<TextInput>(null);
  const sipRef = useRef<TextInput>(null);
  const noteRef = useRef<TextInput>(null);

  // The values the form opened with; "dirty" = anything differs.
  const initial = useRef({ savingType, name, investedAmount, charges, currentValue, sipAmount, startDate, maturityDate, platformId, note }).current;
  useReportDirty(!loading && (
    savingType !== initial.savingType || name !== initial.name || investedAmount !== initial.investedAmount ||
    charges !== initial.charges || currentValue !== initial.currentValue || sipAmount !== initial.sipAmount ||
    startDate !== initial.startDate || maturityDate !== initial.maturityDate || platformId !== initial.platformId ||
    note !== initial.note || !!linkedTx
  ), onDirtyChange);

  const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const investedNum = parseFloat(investedAmount);
  const nameError = name.trim() ? '' : 'Give it a name';
  const investedError = !investedAmount.trim() ? 'Enter the amount'
    : isNaN(investedNum) || investedNum < 0 ? 'Enter a valid amount' : '';
  const startError = isDay(startDate) ? '' : 'Pick the start date';
  const maturityError = !maturityDate || isDay(maturityDate) ? '' : 'Pick the maturity date again';
  const formError = nameError || investedError || startError || maturityError;

  async function handleSubmit() {
    if (formError) {
      setTried(true);
      hError();
      return;
    }

    setLoading(true);
    try {
      const token = await getToken();
      const invested = parseFloat(investedAmount);
      if (isEdit && editing) {
        await apiFetch(`/savings/${editing.id}`, token!, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            type: savingType,
            investedAmount: invested,
            charges: parseFloat(charges) || 0,
            // Blank current value on edit → leave the existing value unchanged.
            currentValue: currentValue ? parseFloat(currentValue) : undefined,
            sipAmount: sipAmount ? parseFloat(sipAmount) : 0, // 0 clears the SIP
            startDate,
            maturityDate: maturityDate || null, // null clears it
            platformId: platformId || null, // null → standalone
            note: note.trim() || null,
          }),
        });
      } else {
        await apiFetch('/savings', token!, {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            type: savingType,
            investedAmount: invested,
            charges: parseFloat(charges) || 0,
            // Blank current value → backend defaults it to the invested amount.
            currentValue: currentValue ? parseFloat(currentValue) : undefined,
            sipAmount: sipAmount ? parseFloat(sipAmount) : undefined,
            startDate,
            maturityDate: maturityDate || undefined,
            platformId: platformId || undefined,
            note: note.trim() || undefined,
            // Only for standalone (bank-funded) buys → reclassified to INVESTMENT.
            transactionId: platformId ? undefined : linkedTx?.id,
          }),
        });
      }
      hSuccess();
      onSuccess();
      onClose();
    } catch (err: any) {
      setAlertInfo({
        title: 'Error',
        message: err.message ?? (isEdit ? 'Failed to save changes.' : 'Failed to add investment.'),
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: 24 }}
    >
      {/* Type chips */}
      <View style={styles.field}>
        <Text style={styles.label}>Type</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -4 }}>
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 4 }}>
            {SAVING_TYPES.map(t => (
              <TouchableOpacity
                key={t.value}
                onPress={() => setSavingType(t.value)}
                style={[styles.typeChip, savingType === t.value && styles.typeChipActive]}
              >
                <Text style={[styles.typeChipText, savingType === t.value && styles.typeChipTextActive]}>
                  {t.icon} {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Investment Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g. Nifty 50 SIP, PPF, SGB 2025"
          placeholderTextColor={c.textFaint}
          style={[styles.input, tried && !!nameError && styles.inputError]}
          maxLength={200}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => investedRef.current?.focus()}
        />
        {tried && !!nameError && <Text style={styles.errorHint}>{nameError}</Text>}
      </View>

      <View style={styles.row3}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Invested (₹)</Text>
          <TextInput
            ref={investedRef}
            value={investedAmount}
            onChangeText={v => { setInvestedAmount(v); if (!currentValue) setCurrentValue(v); }}
            placeholder="0"
            placeholderTextColor={c.textFaint}
            keyboardType="decimal-pad"
            style={[styles.input, tried && !!investedError && styles.inputError]}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => chargesRef.current?.focus()}
          />
          {tried && !!investedError && <Text style={styles.errorHint}>{investedError}</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Charges (₹)</Text>
          <TextInput
            ref={chargesRef}
            value={charges}
            onChangeText={setCharges}
            placeholder="0"
            placeholderTextColor={c.textFaint}
            keyboardType="decimal-pad"
            style={styles.input}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => currentRef.current?.focus()}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Curr. Value (₹)</Text>
          <TextInput
            ref={currentRef}
            value={currentValue}
            onChangeText={setCurrentValue}
            placeholder="optional"
            placeholderTextColor={c.textFaint}
            keyboardType="decimal-pad"
            style={styles.input}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => sipRef.current?.focus()}
          />
        </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>
          {savingType === 'MUTUAL_FUNDS' ? 'Monthly SIP (₹)'
            : savingType === 'RECURRING_DEPOSIT' ? 'Monthly Deposit (₹)'
            : 'Monthly Contribution (₹)'}{' '}
          <Text style={{ color: c.textFaint }}>(optional)</Text>
        </Text>
        <TextInput
          ref={sipRef}
          value={sipAmount}
          onChangeText={setSipAmount}
          placeholder="e.g. 1000 — shows a + button to add each month"
          placeholderTextColor={c.textFaint}
          keyboardType="decimal-pad"
          style={styles.input}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => noteRef.current?.focus()}
        />
      </View>

      <DatePickerField
        label="Start Date"
        value={startDate}
        onChange={setStartDate}
        placeholder="Tap to pick the start date"
        style={{ marginBottom: tried && startError ? 4 : 14 }}
      />
      {tried && !!startError && <Text style={[styles.errorHint, { marginTop: 0, marginBottom: 14 }]}>{startError}</Text>}
      <DatePickerField
        label="Maturity Date (optional)"
        value={maturityDate}
        onChange={setMaturityDate}
        placeholder="Tap to pick (optional)"
        optional
        style={{ marginBottom: tried && maturityError ? 4 : 14 }}
      />
      {tried && !!maturityError && <Text style={[styles.errorHint, { marginTop: 0, marginBottom: 14 }]}>{maturityError}</Text>}

      {/* Platform picker */}
      {platforms.length > 0 && (
        <View style={styles.field}>
          <Text style={styles.label}>Platform <Text style={{ color: c.textFaint }}>(optional)</Text></Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -4 }}>
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 4 }}>
              <TouchableOpacity
                onPress={() => setPlatformId('')}
                style={[styles.typeChip, !platformId && styles.typeChipActive]}
              >
                <Text style={[styles.typeChipText, !platformId && styles.typeChipTextActive]}>None</Text>
              </TouchableOpacity>
              {platforms.map(p => (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => setPlatformId(p.id)}
                  style={[styles.typeChip, platformId === p.id && styles.typeChipActive]}
                >
                  <Text style={[styles.typeChipText, platformId === p.id && styles.typeChipTextActive]}>
                    {p.name} ({formatINR(p.balance)})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>
      )}

      <View style={styles.field}>
        <Text style={styles.label}>Note <Text style={{ color: c.textFaint }}>(optional)</Text></Text>
        <TextInput
          ref={noteRef}
          returnKeyType="done"
          value={note}
          onChangeText={setNote}
          placeholder="e.g. Monthly ₹500 SIP"
          placeholderTextColor={c.textFaint}
          style={styles.input}
          maxLength={300}
        />
      </View>

      {/* Funding source: standalone → link a bank debit; platform → drawn from wallet. */}
      {showLinkField ? (
        <TransactionLinkField
          label="Link bank transaction (optional)"
          value={linkedTx}
          onChange={setLinkedTx}
          suggestAmount={parseFloat(investedAmount) || undefined}
          type="DEBIT"
          pickerTitle="Link the funding transaction"
          pickerSubtitle="The bank debit that paid for this investment"
          helpText="Pick the bank debit that funded this — it'll count as an investment, not an expense."
        />
      ) : (!isEdit && platformId) ? (
        <View style={styles.walletNote}>
          <Text style={styles.walletNoteText}>
            💼 Funded from your wallet balance — no bank transaction needed. The wallet balance will drop by this amount.
          </Text>
        </View>
      ) : null}

      <TouchableOpacity
        style={[styles.submitBtn, (loading || !!formError) && { opacity: 0.5 }]}
        onPress={handleSubmit}
        disabled={loading}
      >
        {loading
          ? <ActivityIndicator color={c.onColor} />
          : <Text style={styles.submitText}>{isEdit ? 'Save Changes' : 'Add Investment'}</Text>
        }
      </TouchableOpacity>
    </ScrollView>

    <AppAlert
      visible={alertInfo !== null}
      title={alertInfo?.title ?? ''}
      message={alertInfo?.message ?? ''}
      onClose={() => setAlertInfo(null)}
    />
    </>
  );
}

// ─── Sheet ──────────────────────────────────────────────────────────────────────

export default function AddSavingSheet({ visible, mode, platforms, onClose, onSuccess, editing }: Props) {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  // The open form reports whether it holds unsaved input.
  const [dirty, setDirty] = useState(false);
  const guard = useDiscardGuard(dirty, onClose);
  const drag = useSheetDrag(visible, guard.requestClose);
  return (
    <>
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={guard.requestClose}
    >
      <View style={styles.modalRoot}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={guard.requestClose} />

        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: keyboardHeight > 0 ? 16 : Math.max(insets.bottom, 24),
              marginBottom: keyboardHeight,
            },
            drag.sheetStyle,
          ]}
        >
          <View {...drag.handlers}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <Text style={styles.title}>
                {mode === 'platform' ? '+ Add Platform' : editing ? 'Edit Investment' : '+ Add Investment'}
              </Text>
              <IconButton icon="✕" label="Close" onPress={guard.requestClose} color={c.textFaint} style={{ marginRight: -10 }} />
            </View>
          </View>

          {mode === 'platform'
            ? <AddPlatformForm onClose={onClose} onSuccess={onSuccess} onDirtyChange={setDirty} />
            : <AddSavingForm platforms={platforms} editing={editing} onClose={onClose} onSuccess={onSuccess} onDirtyChange={setDirty} />
          }
        </Animated.View>
      </View>
    </Modal>
    {guard.discardAlert}
    </>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  modalRoot: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: c.overlay,
  },
  sheet: {
    backgroundColor: c.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    maxHeight: '92%',
  },
  handle: {
    width: 40, height: 4, backgroundColor: c.inputBorder,
    borderRadius: 2, alignSelf: 'center', marginBottom: 16,
  },
  header: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 16,
  },
  title: { fontSize: 18, fontWeight: '700', color: c.text },

  hint: { fontSize: 13, color: c.textMuted, marginBottom: 16, lineHeight: 18 },

  field: { marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '500', color: c.textMuted, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 14, color: c.text, backgroundColor: c.inputBg,
  },

  inputError: { borderColor: c.danger },
  errorHint: { fontSize: 12, color: c.danger, marginTop: 5, marginLeft: 2 },

  row3: { flexDirection: 'row', gap: 8, marginBottom: 14 },

  typeChip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99,
    borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.card,
  },
  typeChipActive: { backgroundColor: c.primary, borderColor: c.primary },
  typeChipText: { fontSize: 12, color: c.textMuted, fontWeight: '500' },
  typeChipTextActive: { color: c.onColor },

  walletNote: {
    backgroundColor: c.chipBg, borderRadius: 12, padding: 12, marginBottom: 14,
    borderWidth: 1, borderColor: c.cardBorder,
  },
  walletNoteText: { fontSize: 12, color: c.textMuted, lineHeight: 17 },

  submitBtn: {
    backgroundColor: c.primary, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center', marginTop: 8,
  },
  submitText: { color: c.onColor, fontSize: 16, fontWeight: '700' },
});
