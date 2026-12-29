import { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import { apiFetch } from '@/lib/api';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { bankColor } from '@/lib/bankColors';
import type { Bank } from '@/components/BankPickerField';

// "Which bank?" — shown when saving a transaction (or a statement import)
// with no bank picked, because a forgotten bank otherwise means editing every
// row afterwards. One tap on a bank saves with it; "Save without a bank" keeps
// the old behaviour; "Go back" returns to the form.
export default function BankAskModal({
  visible, count = 1, onPick, onSkip, onCancel, title, message, skipLabel,
}: {
  visible: boolean;
  /** Override the wording (e.g. "Set bank" from multi-select). */
  title?: string;
  message?: string;
  skipLabel?: string;
  /** How many transactions are being saved — only changes the wording. */
  count?: number;
  onPick: (bankId: string) => void;
  onSkip: () => void;
  onCancel: () => void;
}) {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { getToken } = useAuth();
  const { data: banks } = useQuery({
    queryKey: ['banks'],
    queryFn: async () => apiFetch<Bank[]>('/banks', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });
  // Most recently used first — usually the right one.
  const sorted = useMemo(
    () => [...(banks ?? [])].sort((a, b) => (b.lastTransactionAt ?? '').localeCompare(a.lastTransactionAt ?? '')),
    [banks],
  );
  const what = count === 1 ? 'this transaction' : `these ${count} transactions`;

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.overlay} onPress={onCancel}>
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.icon}>🏦</Text>
          <Text style={styles.title}>{title ?? 'Which bank?'}</Text>
          <Text style={styles.message}>
            {sorted.length
              ? (message ?? `You haven’t picked a bank for ${what}. Tap one to save with it.`)
              : `You haven’t added any banks yet. Go back and tap ＋ in the Bank field to add one, or save without.`}
          </Text>

          {sorted.length > 0 && (
            <ScrollView style={styles.list} contentContainerStyle={styles.listInner}>
              {sorted.map(b => {
                const col = bankColor(b.color);
                return (
                  <TouchableOpacity
                    key={b.id}
                    style={[styles.bank, { borderColor: col.base, backgroundColor: col.soft }]}
                    onPress={() => onPick(b.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Save with ${b.name}`}
                  >
                    <View style={[styles.dot, { backgroundColor: col.base }]} />
                    <Text style={styles.bankName} numberOfLines={1}>{b.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <TouchableOpacity style={styles.skip} onPress={onSkip} accessibilityRole="button">
            <Text style={styles.skipText}>{skipLabel ?? 'Save without a bank'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.back} onPress={onCancel} accessibilityRole="button">
            <Text style={styles.backText}>Go back</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: c.overlay, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: {
    width: '100%', maxWidth: 380, backgroundColor: c.elevated, borderRadius: 24, borderWidth: 1, borderColor: c.cardBorder,
    paddingTop: 22, paddingBottom: 14, paddingHorizontal: 20, alignItems: 'center', elevation: 20,
  },
  icon: { fontSize: 30, marginBottom: 8 },
  title: { fontSize: 18, fontWeight: '800', color: c.text, marginBottom: 6 },
  message: { fontSize: 14, color: c.textMuted, textAlign: 'center', lineHeight: 20, marginBottom: 14 },
  list: { maxHeight: 260, width: '100%' },
  listInner: { gap: 8, paddingBottom: 4 },
  bank: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  bankName: { flex: 1, fontSize: 15, fontWeight: '700', color: c.text },
  skip: { marginTop: 12, paddingVertical: 10, width: '100%', alignItems: 'center', borderRadius: 12, borderWidth: 1, borderColor: c.inputBorder },
  skipText: { fontSize: 14, fontWeight: '600', color: c.textMuted },
  back: { marginTop: 4, paddingVertical: 10, width: '100%', alignItems: 'center' },
  backText: { fontSize: 14, fontWeight: '600', color: c.primary },
});
