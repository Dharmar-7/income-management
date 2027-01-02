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
import { useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiFetch } from '@/lib/api';
import IconButton from '@/components/IconButton';
import { useDiscardGuard } from '@/lib/useDiscardGuard';
import { useSheetDrag } from '@/lib/useSheetDrag';
import { hSelect, hSuccess, hError } from '@/lib/haptics';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import AppAlert from '@/components/AppAlert';
import DatePickerField from '@/components/DatePickerField';
import BankPickerField from '@/components/BankPickerField';
import BankAskModal from '@/components/BankAskModal';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import type { Theme } from '@/lib/theme';

import { dayKey } from '@income/core/txView';

interface Category {
  id: string;
  name: string;
  icon: string;
}

type TxType = 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT' | 'TRANSFER';

// The subset of a transaction the sheet needs to pre-fill the edit form.
export interface EditingTransaction {
  id: string;
  merchant: string;
  amount: number;
  date: string;
  type: TxType;
  description: string | null;
  category: { id: string } | null;
  bank?: { id: string } | null;
  upiId?: string | null; // the other side's UPI ID (bank SMS) — a new name can be remembered for it
}

interface Props {
  visible: boolean;
  categories: Category[];
  onClose: () => void;
  /** Called after a save; `saved` says what was added/changed (for a toast). */
  onSuccess: (saved?: { amount: number; merchant: string; isEdit: boolean }) => void;
  // When set, the sheet edits this transaction instead of creating a new one.
  editing?: EditingTransaction | null;
  // Type preselected for a NEW transaction (e.g. from the Quick-add widget).
  initialType?: 'DEBIT' | 'CREDIT';
}

// Today as a local calendar day. (toISOString() is UTC, so before 5:30 am IST
// it would say yesterday.)
function todayISO() {
  return dayKey(new Date());
}

// Remembered on this phone so the sheet can offer them first next time.
const RECENT_CATS_KEY = 'velora-recent-categories';     // category ids, newest first
const RECENT_MERCHANTS_KEY = 'velora-recent-merchants'; // { name, categoryId }, newest first
const RECENT_CATS_SHOWN = 6;
const RECENT_MERCHANTS_KEPT = 40;
const SUGGESTIONS_SHOWN = 8;

interface RecentMerchant { name: string; categoryId: string }

// Transactions already in the React Query cache (the Transactions list pages),
// newest first as the list shows them — a free source of past merchants/categories.
type CachedTx = { merchant?: string; category?: { id: string } | null };
function cachedTransactions(qc: ReturnType<typeof useQueryClient>): CachedTx[] {
  const out: CachedTx[] = [];
  for (const [, data] of qc.getQueriesData<{ pages?: { data?: CachedTx[] }[] }>({ queryKey: ['transactions', 'list'] })) {
    for (const page of data?.pages ?? []) out.push(...(page.data ?? []));
  }
  return out;
}

async function readJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const v = await AsyncStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function AddTransactionSheet({ visible, categories, onClose, onSuccess, editing, initialType }: Props) {
  const { getToken } = useAuth();
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [alertInfo, setAlertInfo] = useState<{ title: string; message: string } | null>(null);
  const queryClient = useQueryClient();

  const isEdit = !!editing;

  const [txType, setTxType] = useState<TxType>('DEBIT');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [bankId, setBankId] = useState<string | null>(null);
  const [date, setDate] = useState(todayISO);
  const [description, setDescription] = useState('');
  const [showCategories, setShowCategories] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rememberName, setRememberName] = useState(true);
  const [askBank, setAskBank] = useState(false); // "Which bank?" before saving a new one with none
  const [tried, setTried] = useState(false);     // Save tapped → show inline hints for missing fields
  const [merchantFocused, setMerchantFocused] = useState(false);
  const [recentCatIds, setRecentCatIds] = useState<string[]>([]);
  const [recentMerchants, setRecentMerchants] = useState<RecentMerchant[]>([]);
  const amountRef = useRef<TextInput>(null);
  const merchantRef = useRef<TextInput>(null);
  const noteRef = useRef<TextInput>(null);
  // What the form held when it opened — "dirty" = anything differs from this.
  const initial = useRef({ txType: 'DEBIT' as TxType, amount: '', merchant: '', categoryId: '', bankId: null as string | null, date: todayISO(), description: '' });
  const toast = useToast();
  const nameChanged = !!editing && merchant.trim() !== '' && merchant.trim() !== editing.merchant;
  // The transaction's day as the user sees it (local time, not the UTC day).
  const editingDay = editing ? dayKey(new Date(editing.date)) : '';

  // When the sheet opens, seed the form: from the transaction being edited,
  // or back to blank defaults for a new one.
  useEffect(() => {
    if (!visible) return;
    if (editing) {
      const seed = {
        txType: editing.type,
        amount: String(editing.amount),
        merchant: editing.merchant,
        categoryId: editing.category?.id ?? '',
        bankId: editing.bank?.id ?? null,
        date: dayKey(new Date(editing.date)),
        description: editing.description ?? '',
      };
      initial.current = seed;
      setTxType(seed.txType);
      setAmount(seed.amount);
      setMerchant(seed.merchant);
      setCategoryId(seed.categoryId);
      setBankId(seed.bankId);
      setDate(seed.date);
      setDescription(seed.description);
    } else {
      reset();
      if (initialType) setTxType(initialType);
      initial.current = { ...initial.current, txType: initialType ?? 'DEBIT', date: todayISO() };
      // New entry → straight to the amount (after the slide-in, or the keyboard won't open).
      const t = setTimeout(() => amountRef.current?.focus(), 350);
      setShowCategories(false);
      setRememberName(true);
      setTried(false);
      return () => clearTimeout(t);
    }
    setShowCategories(false);
    setRememberName(true);
    setTried(false);
  }, [visible, editing]); // eslint-disable-line react-hooks/exhaustive-deps -- initialType is read only when the sheet opens

  // Recent categories + past merchants: remembered on this phone, topped up from
  // transactions already loaded in the Transactions list.
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    (async () => {
      const [cats, merchants] = await Promise.all([
        readJSON<string[]>(RECENT_CATS_KEY, []),
        readJSON<RecentMerchant[]>(RECENT_MERCHANTS_KEY, []),
      ]);
      const cached = cachedTransactions(queryClient);
      const catIds = [...cats];
      const seen = new Set(merchants.map(m => m.name.toLowerCase()));
      const allMerchants = [...merchants];
      for (const t of cached) {
        const cat = t.category?.id;
        if (cat && !catIds.includes(cat)) catIds.push(cat);
        const name = t.merchant?.trim();
        if (name && !seen.has(name.toLowerCase())) {
          seen.add(name.toLowerCase());
          allMerchants.push({ name, categoryId: cat ?? '' });
        }
      }
      if (!alive) return;
      setRecentCatIds(catIds);
      setRecentMerchants(allMerchants);
    })();
    return () => { alive = false; };
  }, [visible, queryClient]);

  function rememberRecent(name: string, catId: string) {
    const cats = catId ? [catId, ...recentCatIds.filter(id => id !== catId)].slice(0, 20) : recentCatIds;
    const merchants = [
      { name, categoryId: catId },
      ...recentMerchants.filter(m => m.name.toLowerCase() !== name.toLowerCase()),
    ].slice(0, RECENT_MERCHANTS_KEPT);
    AsyncStorage.setItem(RECENT_CATS_KEY, JSON.stringify(cats)).catch(() => {});
    AsyncStorage.setItem(RECENT_MERCHANTS_KEY, JSON.stringify(merchants)).catch(() => {});
  }

  function reset() {
    setTxType('DEBIT');
    setAmount('');
    setMerchant('');
    setCategoryId('');
    setBankId(null);
    setDate(todayISO());
    setDescription('');
    setShowCategories(false);
  }

  function handleClose() {
    reset();
    onClose();
  }

  const init = initial.current;
  const dirty = !loading && (
    txType !== init.txType || amount !== init.amount || merchant !== init.merchant ||
    categoryId !== init.categoryId || date !== init.date || description !== init.description ||
    // A new entry's bank is pre-filled with the last used one, so only count it when editing.
    (isEdit && bankId !== init.bankId)
  );
  const guard = useDiscardGuard(dirty, handleClose);
  const drag = useSheetDrag(visible, guard.requestClose);

  // Inline validation (shown once Save has been tapped).
  const parsedAmount = parseFloat(amount);
  const amountError = !amount.trim() ? 'Enter the amount'
    : isNaN(parsedAmount) || parsedAmount <= 0 ? 'Enter an amount above ₹0' : '';
  const merchantError = merchant.trim() ? '' : txType === 'CREDIT' ? 'Who was it from?' : 'Who was it paid to?';
  const dateError = /^\d{4}-\d{2}-\d{2}$/.test(date) ? '' : 'Pick a date';
  const canSave = !amountError && !merchantError && !dateError;

  // Past merchants matching what's typed (starts-with first), not the exact name.
  const suggestions = useMemo(() => {
    const q = merchant.trim().toLowerCase();
    if (!q) return [];
    const hits = recentMerchants.filter(m => m.name.toLowerCase().includes(q) && m.name.toLowerCase() !== q);
    hits.sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
    return hits.slice(0, SUGGESTIONS_SHOWN);
  }, [merchant, recentMerchants]);

  const recentCats = useMemo(
    () => recentCatIds.map(id => categories.find(c => c.id === id)).filter((c): c is Category => !!c).slice(0, RECENT_CATS_SHOWN),
    [recentCatIds, categories],
  );

  function pickSuggestion(m: RecentMerchant) {
    hSelect();
    setMerchant(m.name);
    if (!categoryId && m.categoryId && categories.some(c => c.id === m.categoryId)) setCategoryId(m.categoryId);
    setMerchantFocused(false);
    noteRef.current?.focus();
  }

  // bankOverride: the bank just tapped in "Which bank?"; skipBankAsk: "Save without a bank".
  async function handleSubmit(bankOverride?: string, skipBankAsk = false) {
    if (!canSave) {
      setTried(true);
      hError();
      if (amountError) amountRef.current?.focus();
      else if (merchantError) merchantRef.current?.focus();
      return;
    }
    const parsed = parsedAmount;

    // New transaction with no bank → ask first (forgetting means editing it later).
    const chosenBank = bankOverride ?? bankId;
    if (!isEdit && !chosenBank && !skipBankAsk) {
      setAskBank(true);
      return;
    }

    setLoading(true);
    try {
      const token = await getToken();
      if (isEdit && editing) {
        // PATCH only the editable fields. Empty category/note are sent as ''
        // so the backend can clear them.
        const remember = nameChanged && !!editing.upiId && rememberName;
        const saved = await apiFetch<{ merchant: string; renamedOthers?: number }>(`/transactions/${editing.id}`, token!, {
          method: 'PATCH',
          body: JSON.stringify({
            amount: parsed,
            merchant: merchant.trim(),
            type: txType,
            // Only send the date when it was changed, so editing the category
            // or note never resets the time or moves it to another day.
            ...(date !== editingDay ? { date } : {}),
            categoryId,
            bankId: bankId ?? '',
            description: description.trim(),
            ...(remember ? { rememberName: true } : {}),
          }),
        });
        if (remember && saved?.renamedOthers !== undefined) {
          const n = saved.renamedOthers;
          toast.show(
            `Velora will call ${editing.upiId} “${saved.merchant}” from now on` +
              (n ? `, and renamed ${n} earlier ${n === 1 ? 'one' : 'ones'}.` : '.'),
            { type: 'success' },
          );
        }
      } else {
        await apiFetch('/transactions', token!, {
          method: 'POST',
          body: JSON.stringify({
            amount: parsed,
            merchant: merchant.trim(),
            type: txType,
            date,
            categoryId: categoryId || undefined,
            bankId: chosenBank || undefined,
            description: description.trim() || undefined,
          }),
        });
      }
      rememberRecent(merchant.trim(), categoryId);
      hSuccess();
      reset();
      onSuccess({ amount: parsed, merchant: merchant.trim(), isEdit });
      onClose();
    } catch (err: any) {
      setAlertInfo({
        title: 'Error',
        message: err.message ?? (isEdit ? 'Failed to save changes.' : 'Failed to add transaction.'),
      });
    } finally {
      setLoading(false);
    }
  }

  const selectedCategory = categories.find(c => c.id === categoryId);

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
          {/* Handle + header: drag down to close */}
          <View {...drag.handlers}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <Text style={styles.title}>{isEdit ? 'Edit Transaction' : 'Add Transaction'}</Text>
              <IconButton icon="✕" label="Close" onPress={guard.requestClose} color={c.textFaint} style={{ marginRight: -10 }} />
            </View>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 24 }}
          >

            {/* Type toggle */}
            <View style={styles.typeToggle}>
              <TouchableOpacity
                style={[styles.typeBtn, txType === 'DEBIT' && styles.typeBtnDebit]}
                onPress={() => setTxType('DEBIT')}
              >
                <Text style={[styles.typeBtnText, txType === 'DEBIT' && styles.typeBtnTextActive]}>
                  💸 Expense
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.typeBtn, txType === 'CREDIT' && styles.typeBtnCredit]}
                onPress={() => setTxType('CREDIT')}
              >
                <Text style={[styles.typeBtnText, txType === 'CREDIT' && styles.typeBtnTextActive]}>
                  💰 Income
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.typeBtn, txType === 'REFUND' && styles.typeBtnRefund]}
                onPress={() => setTxType('REFUND')}
              >
                <Text style={[styles.typeBtnText, txType === 'REFUND' && styles.typeBtnTextActive]}>
                  ↩️ Refund
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.typeBtn, txType === 'INVESTMENT' && styles.typeBtnInvestment]}
                onPress={() => setTxType('INVESTMENT')}
              >
                <Text style={[styles.typeBtnText, txType === 'INVESTMENT' && styles.typeBtnTextActive]}>
                  📊 Investment
                </Text>
              </TouchableOpacity>
            </View>

            {/* Amount */}
            <View style={styles.field}>
              <Text style={styles.label}>Amount (₹)</Text>
              <TextInput
                ref={amountRef}
                value={amount}
                onChangeText={setAmount}
                placeholder="0.00"
                placeholderTextColor={c.textFaint}
                keyboardType="decimal-pad"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => merchantRef.current?.focus()}
                style={[styles.input, tried && !!amountError && styles.inputError]}
                accessibilityLabel="Amount in rupees"
              />
              {tried && !!amountError && <Text style={styles.errorHint}>{amountError}</Text>}
            </View>

            {/* Merchant */}
            <View style={styles.field}>
              <Text style={styles.label}>
                {txType === 'DEBIT' ? 'Merchant / Paid to'
                  : txType === 'REFUND' ? 'Refunded by'
                  : txType === 'INVESTMENT' ? 'Platform / App'
                  : 'Received from'}
              </Text>
              <TextInput
                ref={merchantRef}
                value={merchant}
                onChangeText={setMerchant}
                onFocus={() => setMerchantFocused(true)}
                onBlur={() => setMerchantFocused(false)}
                placeholder={txType === 'DEBIT' ? 'e.g. Electricity Board'
                  : txType === 'REFUND' ? 'e.g. IRCTC'
                  : txType === 'INVESTMENT' ? 'e.g. Groww, Zerodha'
                  : 'e.g. Salary'}
                placeholderTextColor={c.textFaint}
                style={[styles.input, tried && !!merchantError && styles.inputError]}
                maxLength={200}
                autoCapitalize="words"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => noteRef.current?.focus()}
              />
              {tried && !!merchantError && <Text style={styles.errorHint}>{merchantError}</Text>}
              {merchantFocused && suggestions.length > 0 && (
                <View style={styles.suggestRow}>
                  {suggestions.map(m => (
                    <TouchableOpacity
                      key={m.name}
                      style={styles.suggestChip}
                      onPress={() => pickSuggestion(m)}
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${m.name}`}
                    >
                      <Text style={styles.suggestText} numberOfLines={1}>
                        {categories.find(cat => cat.id === m.categoryId)?.icon ?? '🕘'} {m.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {editing?.upiId && nameChanged && (
                <TouchableOpacity
                  onPress={() => setRememberName(v => !v)}
                  activeOpacity={0.7}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: rememberName }}
                  style={styles.rememberRow}
                >
                  <View style={[styles.checkbox, rememberName && { backgroundColor: c.primary, borderColor: c.primary }]}>
                    {rememberName && <Text style={styles.checkMark}>✓</Text>}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rememberText}>Remember this name for {editing.upiId}</Text>
                    <Text style={styles.rememberHint}>Earlier and future payments with this UPI ID get the same name (and category).</Text>
                  </View>
                </TouchableOpacity>
              )}
            </View>

            {/* Category */}
            <View style={styles.field}>
              <Text style={styles.label}>Category</Text>
              {recentCats.length > 0 && (
                <View style={styles.recentRow}>
                  {recentCats.map(cat => {
                    const on = categoryId === cat.id;
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        style={[styles.recentChip, on && styles.recentChipOn]}
                        onPress={() => { hSelect(); setCategoryId(on ? '' : cat.id); setShowCategories(false); }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.recentChipText, on && styles.recentChipTextOn]} numberOfLines={1}>
                          {cat.icon} {cat.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              <TouchableOpacity
                style={styles.input}
                onPress={() => setShowCategories(v => !v)}
              >
                <Text style={selectedCategory ? styles.inputText : styles.inputPlaceholder}>
                  {selectedCategory ? `${selectedCategory.icon} ${selectedCategory.name}` : 'Uncategorized (tap to select)'}
                </Text>
              </TouchableOpacity>

              {showCategories && (
                <View style={styles.categoryList}>
                  <TouchableOpacity
                    style={[styles.categoryItem, !categoryId && styles.categoryItemActive]}
                    onPress={() => { setCategoryId(''); setShowCategories(false); }}
                  >
                    <Text style={styles.categoryItemText}>📦 Uncategorized</Text>
                  </TouchableOpacity>
                  {categories.map(c => (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.categoryItem, categoryId === c.id && styles.categoryItemActive]}
                      onPress={() => { setCategoryId(c.id); setShowCategories(false); }}
                    >
                      <Text style={styles.categoryItemText}>{c.icon} {c.name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* Bank */}
            <BankPickerField
              label="Bank"
              value={bankId}
              onChange={setBankId}
              autoDefaultLastUsed={!isEdit}
            />

            {/* Date */}
            <View style={styles.field}>
              <DatePickerField label="Date" value={date} onChange={setDate} placeholder="Tap to pick a date" />
              {tried && !!dateError && <Text style={styles.errorHint}>{dateError}</Text>}
            </View>

            {/* Note */}
            <View style={styles.field}>
              <Text style={styles.label}>Note <Text style={{ color: c.textFaint }}>(optional)</Text></Text>
              <TextInput
                ref={noteRef}
                value={description}
                onChangeText={setDescription}
                placeholder="e.g. Q1 electricity bill"
                placeholderTextColor={c.textFaint}
                style={styles.input}
                maxLength={500}
                returnKeyType="done"
              />
            </View>

            {/* Submit */}
            <TouchableOpacity
              // Dimmed until amount + name are filled; tapping anyway points at what's missing.
              style={[styles.submitBtn, (loading || !canSave) && { opacity: 0.5 }]}
              onPress={() => handleSubmit()}
              disabled={loading}
              accessibilityRole="button"
              accessibilityState={{ disabled: loading || !canSave }}
            >
              {loading
                ? <ActivityIndicator color={c.onColor} />
                : <Text style={styles.submitText}>{isEdit ? 'Save Changes' : 'Add Transaction'}</Text>
              }
            </TouchableOpacity>

          </ScrollView>
        </Animated.View>
      </View>
    </Modal>

    <BankAskModal
      visible={askBank}
      onPick={id => { setAskBank(false); setBankId(id); handleSubmit(id); }}
      onSkip={() => { setAskBank(false); handleSubmit(undefined, true); }}
      onCancel={() => setAskBank(false)}
    />
    <AppAlert
      visible={alertInfo !== null}
      title={alertInfo?.title ?? ''}
      message={alertInfo?.message ?? ''}
      onClose={() => setAlertInfo(null)}
    />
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
    maxHeight: '90%',
  },
  handle: {
    width: 40, height: 4, backgroundColor: c.inputBorder,
    borderRadius: 2, alignSelf: 'center', marginBottom: 16,
  },
  header: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 20,
  },
  title: { fontSize: 18, fontWeight: '700', color: c.text },

  typeToggle: {
    flexDirection: 'row', borderRadius: 12, overflow: 'hidden',
    backgroundColor: c.chipBg, marginBottom: 16,
  },
  typeBtn: {
    flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 12,
  },
  typeBtnDebit: { backgroundColor: c.danger },
  typeBtnCredit: { backgroundColor: c.success },
  typeBtnRefund: { backgroundColor: c.teal },
  typeBtnInvestment: { backgroundColor: c.primary },
  typeBtnText: { fontSize: 14, fontWeight: '600', color: c.textMuted },
  typeBtnTextActive: { color: c.onColor },

  field: { marginBottom: 14 },
  rememberRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 10 },
  checkbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: c.textFaint,
    alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  checkMark: { color: c.onColor, fontSize: 12, fontWeight: '800' },
  rememberText: { fontSize: 13, fontWeight: '600', color: c.text },
  rememberHint: { fontSize: 11.5, color: c.textMuted, marginTop: 2, lineHeight: 16 },
  label: { fontSize: 12, fontWeight: '500', color: c.textMuted, marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 14, color: c.text, backgroundColor: c.inputBg,
    justifyContent: 'center',
  },
  inputError: { borderColor: c.danger },
  errorHint: { fontSize: 12, color: c.danger, marginTop: 5, marginLeft: 2 },
  suggestRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  suggestChip: {
    maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.inputBorder,
  },
  suggestText: { fontSize: 13, color: c.text },
  recentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  recentChip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
    backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.inputBorder,
  },
  recentChipOn: { backgroundColor: c.primary, borderColor: c.primary },
  recentChipText: { fontSize: 13, color: c.text, fontWeight: '500' },
  recentChipTextOn: { color: c.onColor, fontWeight: '700' },
  inputText: { fontSize: 14, color: c.text },
  inputPlaceholder: { fontSize: 14, color: c.textFaint },

  categoryList: {
    borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12,
    marginTop: 6, overflow: 'hidden',
  },
  categoryItem: {
    paddingHorizontal: 14, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: c.cardBorder,
  },
  categoryItemActive: { backgroundColor: c.chipBg },
  categoryItemText: { fontSize: 14, color: c.text },

  submitBtn: {
    backgroundColor: c.primary, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center', marginTop: 8,
  },
  submitText: { color: c.onColor, fontSize: 16, fontWeight: '700' },
});
