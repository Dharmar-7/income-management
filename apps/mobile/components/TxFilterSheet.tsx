import { useMemo, type ReactNode } from 'react';
import { Animated, Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { bankColor } from '@/lib/bankColors';
import { hSelect } from '@/lib/haptics';
import DatePickerField from '@/components/DatePickerField';
import { useSheetDrag } from '@/lib/useSheetDrag';
import {
  DEFAULT_FILTERS, dayKey, PERIOD_LABEL, SORT_LABEL, SOURCE_LABEL, TYPE_LABEL,
  type Period, type SortKey, type TxFilters, type TxSource, type TxType,
} from '@income/core/txView';

// One sheet for every way to narrow the Transactions list. Each tap applies
// straight away (the list behind updates live); "Reset" puts everything back.

export interface FilterBank { id: string; name: string; color: string; transactionCount: number; lastTransactionAt: string | null }
export interface FilterCategory { id: string; name: string; icon: string }

interface Props {
  visible: boolean;
  filters: TxFilters;
  onChange: (next: TxFilters) => void;
  onClose: () => void;
  categories: FilterCategory[];
  banks: FilterBank[];
  resultCount?: number;
}

const TYPES: ('' | TxType)[] = ['', 'DEBIT', 'CREDIT', 'REFUND', 'INVESTMENT', 'TRANSFER'];
const PERIODS = Object.keys(PERIOD_LABEL) as Period[];
const SORTS = Object.keys(SORT_LABEL) as SortKey[];
const SOURCES: TxSource[] = ['', 'SMS', 'MANUAL', 'STATEMENT'];

function lastLabel(iso: string | null) {
  if (!iso) return 'none yet';
  return `last ${new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

type Styles = ReturnType<typeof makeStyles>;
interface ChipProps { active: boolean; onPress: () => void; children: ReactNode; label: string }

function ChipBase({ active, onPress, children, label, styles }: ChipProps & { styles: Styles }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      {children}
    </TouchableOpacity>
  );
}

function ChipText({ active, children, styles }: { active: boolean; children: ReactNode; styles: Styles }) {
  return <Text style={[styles.chipText, active && styles.chipTextActive]}>{children}</Text>;
}

export default function TxFilterSheet({ visible, filters, onChange, onClose, categories, banks, resultCount }: Props) {
  const { theme: c } = useTheme();
  const drag = useSheetDrag(visible, onClose);
  const styles = useMemo(() => makeStyles(c), [c]);
  const insets = useSafeAreaInsets();

  function set<K extends keyof TxFilters>(key: K, value: TxFilters[K]) {
    hSelect();
    onChange({ ...filters, [key]: value });
  }

  // "Pick date" starts on today; any other period drops the picked days.
  function pickPeriod(p: Period) {
    hSelect();
    if (p === 'custom') {
      onChange({ ...filters, period: p, ...(filters.from || filters.to ? {} : { from: dayKey(new Date()), to: '' }) });
    } else {
      onChange({ ...filters, period: p, from: '', to: '' });
    }
  }
  function setDays(from: string, to: string) {
    hSelect();
    onChange({ ...filters, period: 'custom', from, to });
  }
  const today = dayKey(new Date());
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); })();
  const oneDay = !filters.to || filters.to === filters.from;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.root}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} accessibilityLabel="Close filters" />
        <Animated.View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }, drag.sheetStyle]}>
          <View {...drag.handlers}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <Text style={styles.title}>Filters</Text>
              <TouchableOpacity
                onPress={() => { hSelect(); onChange({ ...DEFAULT_FILTERS, search: filters.search }); }}
                style={styles.resetBtn}
                accessibilityRole="button"
                accessibilityLabel="Reset filters"
              >
                <Text style={styles.reset}>Reset</Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
            <Text style={styles.section}>When</Text>
            <View style={styles.wrap}>
              {PERIODS.map(p => (
                <ChipBase styles={styles} key={p} active={filters.period === p} onPress={() => pickPeriod(p)} label={PERIOD_LABEL[p]}>
                  <ChipText styles={styles} active={filters.period === p}>{PERIOD_LABEL[p]}</ChipText>
                </ChipBase>
              ))}
            </View>
            {filters.period === 'custom' && (
              <View style={styles.datePick}>
                <DatePickerField
                  label={oneDay ? 'Date' : 'From'}
                  value={filters.from ?? ''}
                  onChange={v => setDays(v, filters.to ?? '')}
                  placeholder="Tap to pick a date"
                />
                <DatePickerField
                  label="To (optional, for a range)"
                  value={filters.to ?? ''}
                  onChange={v => setDays(filters.from ?? '', v)}
                  placeholder="Leave empty for one day"
                  optional
                />
                <View style={styles.wrap}>
                  <ChipBase styles={styles} active={oneDay && filters.from === today} onPress={() => setDays(today, '')} label="Today">
                    <ChipText styles={styles} active={oneDay && filters.from === today}>Today</ChipText>
                  </ChipBase>
                  <ChipBase styles={styles} active={oneDay && filters.from === yesterday} onPress={() => setDays(yesterday, '')} label="Yesterday">
                    <ChipText styles={styles} active={oneDay && filters.from === yesterday}>Yesterday</ChipText>
                  </ChipBase>
                </View>
              </View>
            )}

            <Text style={styles.section}>Type</Text>
            <View style={styles.wrap}>
              {TYPES.map(t => (
                <ChipBase styles={styles} key={t || 'any'} active={filters.type === t} onPress={() => set('type', t)} label={t ? TYPE_LABEL[t] : 'Any type'}>
                  <ChipText styles={styles} active={filters.type === t}>{t ? TYPE_LABEL[t] : 'Any'}</ChipText>
                </ChipBase>
              ))}
            </View>

            {banks.length > 0 && (
              <>
                <Text style={styles.section}>Bank</Text>
                <View style={styles.wrap}>
                  <ChipBase styles={styles} active={filters.bankId === ''} onPress={() => set('bankId', '')} label="Any bank">
                    <ChipText styles={styles} active={filters.bankId === ''}>Any</ChipText>
                  </ChipBase>
                  {banks.map(b => {
                    const active = filters.bankId === b.id;
                    return (
                      <ChipBase styles={styles} key={b.id} active={active} onPress={() => set('bankId', active ? '' : b.id)} label={`${b.name} bank`}>
                        <View style={styles.bankChipInner}>
                          <View style={[styles.dot, { backgroundColor: bankColor(b.color).base }]} />
                          <View>
                            <ChipText styles={styles} active={active}>{b.name}</ChipText>
                            <Text style={[styles.bankMeta, active && styles.chipTextActive]}>
                              {lastLabel(b.lastTransactionAt)} · {b.transactionCount}
                            </Text>
                          </View>
                        </View>
                      </ChipBase>
                    );
                  })}
                  <ChipBase styles={styles} active={filters.bankId === 'none'} onPress={() => set('bankId', filters.bankId === 'none' ? '' : 'none')} label="No bank set">
                    <ChipText styles={styles} active={filters.bankId === 'none'}>No bank</ChipText>
                  </ChipBase>
                </View>
              </>
            )}

            {categories.length > 0 && (
              <>
                <Text style={styles.section}>Category</Text>
                <View style={styles.wrap}>
                  <ChipBase styles={styles} active={filters.categoryId === ''} onPress={() => set('categoryId', '')} label="Any category">
                    <ChipText styles={styles} active={filters.categoryId === ''}>Any</ChipText>
                  </ChipBase>
                  {categories.map(cat => {
                    const active = filters.categoryId === cat.id;
                    return (
                      <ChipBase styles={styles} key={cat.id} active={active} onPress={() => set('categoryId', active ? '' : cat.id)} label={cat.name}>
                        <ChipText styles={styles} active={active}>{cat.icon} {cat.name}</ChipText>
                      </ChipBase>
                    );
                  })}
                </View>
              </>
            )}

            <Text style={styles.section}>Came from</Text>
            <View style={styles.wrap}>
              {SOURCES.map(s => (
                <ChipBase styles={styles} key={s || 'any'} active={filters.source === s} onPress={() => set('source', s)} label={s ? SOURCE_LABEL[s] : 'Any source'}>
                  <ChipText styles={styles} active={filters.source === s}>{s ? SOURCE_LABEL[s] : 'Anywhere'}</ChipText>
                </ChipBase>
              ))}
            </View>

            <Text style={styles.section}>Sort</Text>
            <View style={styles.wrap}>
              {SORTS.map(s => (
                <ChipBase styles={styles} key={s} active={filters.sort === s} onPress={() => set('sort', s)} label={SORT_LABEL[s]}>
                  <ChipText styles={styles} active={filters.sort === s}>{SORT_LABEL[s]}</ChipText>
                </ChipBase>
              ))}
            </View>
          </ScrollView>

          <TouchableOpacity style={styles.done} onPress={onClose} accessibilityRole="button">
            <Text style={styles.doneText}>
              {resultCount === undefined ? 'Done' : `Show ${resultCount} transaction${resultCount === 1 ? '' : 's'}`}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  datePick: { marginTop: 10, gap: 8 },
  root: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: c.overlay },
  sheet: { backgroundColor: c.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 10, maxHeight: '85%' },
  handle: { width: 40, height: 4, backgroundColor: c.inputBorder, borderRadius: 2, alignSelf: 'center', marginBottom: 12 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  title: { fontSize: 18, fontWeight: '700', color: c.text },
  resetBtn: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  reset: { fontSize: 14, fontWeight: '600', color: c.primary, padding: 4 },
  section: { fontSize: 12, fontWeight: '700', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 99, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.card },
  chipActive: { backgroundColor: c.contrast, borderColor: c.contrast },
  chipText: { fontSize: 13, color: c.textMuted, fontWeight: '500' },
  chipTextActive: { color: c.contrastText },
  bankChipInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  bankMeta: { fontSize: 10, color: c.textFaint },
  done: { backgroundColor: c.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  doneText: { color: c.onColor, fontSize: 15, fontWeight: '700' },
});
