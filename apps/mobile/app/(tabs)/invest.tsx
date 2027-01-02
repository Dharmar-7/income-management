import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { hSelect } from '@/lib/haptics';
import CoachScreen from './coach';
import StockCheckScreen from './stock-check';
import FundCheckScreen from './fund-check';

// 💹 Invest: one menu entry instead of three. Coach, Stock Check and Fund Check
// sit behind a segmented switch, and the last one used is remembered. Other
// screens can open a segment directly with /(tabs)/invest?tab=coach|stocks|funds.

type Seg = 'coach' | 'stocks' | 'funds';
const SEGS: { key: Seg; label: string }[] = [
  { key: 'coach', label: '🧭 Coach' },
  { key: 'stocks', label: '📈 Stocks' },
  { key: 'funds', label: '🧺 Funds' },
];
const PREF = 'velora-invest-tab';
const isSeg = (v: unknown): v is Seg => v === 'coach' || v === 'stocks' || v === 'funds';

export default function InvestScreen() {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const params = useLocalSearchParams<{ tab?: string }>();
  const [seg, setSeg] = useState<Seg>(isSeg(params.tab) ? params.tab : 'coach');
  const [linkTab, setLinkTab] = useState(params.tab);

  // A link with ?tab= wins (applied while rendering when the param changes)…
  if (params.tab !== linkTab) {
    setLinkTab(params.tab);
    if (isSeg(params.tab)) setSeg(params.tab);
  }
  // …otherwise come back to the last segment used.
  useEffect(() => {
    if (isSeg(params.tab)) return;
    AsyncStorage.getItem(PREF).then(v => { if (isSeg(v)) setSeg(v); }).catch(() => {});
    // Only on first open; later param changes are handled above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(s: Seg) {
    hSelect();
    setSeg(s);
    AsyncStorage.setItem(PREF, s).catch(() => {});
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.bar} accessibilityRole="tablist">
        {SEGS.map(s => {
          const on = s.key === seg;
          return (
            <TouchableOpacity
              key={s.key}
              style={[styles.seg, on && styles.segOn]}
              onPress={() => choose(s.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              activeOpacity={0.8}
            >
              <Text style={[styles.segText, on && styles.segTextOn]}>{s.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.body}>
        {seg === 'coach' && <CoachScreen />}
        {seg === 'stocks' && <StockCheckScreen />}
        {seg === 'funds' && <FundCheckScreen />}
      </View>
    </View>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  wrap: { flex: 1, backgroundColor: c.bg },
  bar: {
    flexDirection: 'row', gap: 4, marginHorizontal: 16, marginTop: 10, marginBottom: 2, padding: 4,
    borderRadius: 14, backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.chipBorder,
  },
  seg: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10 },
  segOn: { backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
  segText: { fontSize: 13, fontWeight: '700', color: c.textMuted },
  segTextOn: { color: c.text },
  body: { flex: 1 },
});
