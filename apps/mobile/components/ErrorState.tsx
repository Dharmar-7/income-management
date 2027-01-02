import { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { hLight } from '@/lib/haptics';

/**
 * Shown instead of an empty state / ₹0 when a load fails, so "couldn't load"
 * never looks like "you have nothing". Use it when a query has `isError`.
 * `compact` fits inside a card on the Dashboard.
 */
export default function ErrorState({ what = 'this', onRetry, compact }: {
  what?: string; onRetry?: () => void; compact?: boolean;
}) {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={[styles.box, compact && styles.compact]} accessibilityRole="alert">
      {!compact && <Text style={styles.icon}>⚠️</Text>}
      <Text style={styles.title}>Couldn’t load {what}</Text>
      {!compact && (
        <Text style={styles.body}>Check your connection. If Velora was idle, the server may still be waking up.</Text>
      )}
      {onRetry && (
        <TouchableOpacity
          style={styles.btn}
          onPress={() => { hLight(); onRetry(); }}
          accessibilityRole="button"
          accessibilityLabel={`Try loading ${what} again`}
          hitSlop={8}
        >
          <Text style={styles.btnText}>Try again</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  box: { alignItems: 'center', padding: 24, gap: 6 },
  compact: { padding: 12, gap: 4 },
  icon: { fontSize: 28, marginBottom: 4 },
  title: { fontSize: 15, fontWeight: '700', color: c.text, textAlign: 'center' },
  body: { fontSize: 13, color: c.textMuted, textAlign: 'center', lineHeight: 18 },
  btn: { marginTop: 8, backgroundColor: c.primary, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10, minHeight: 40, justifyContent: 'center' },
  btnText: { color: c.onColor, fontWeight: '700', fontSize: 14 },
});
