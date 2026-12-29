import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch } from '@/lib/api';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/ToastContext';
import { SkeletonList } from '@/components/Skeleton';
import FixNameSheet, { type FixTarget } from '@/components/FixNameSheet';
import { hSelect, hSuccess, hError } from '@/lib/haptics';
import { bankColor } from '@/lib/bankColors';
import type { Theme } from '@/lib/theme';
import {
  CLEANUP_KEY,
  ISSUE_LABEL,
  visibleGroups,
  fixedMessage,
  undoneMessage,
  useLooksFine,
  isFine,
  attentionCount,
  type CleanupGroup,
  type CleanupResponse,
  type FixBody,
  type FixResult,
} from '@/lib/cleanup';

const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '';

// "Fix names & categories": every name in your transactions, with the ones
// that look wrong first. Fix a whole name at once — rename it (or merge it
// into one you already have), re-file it, and remember it for future SMS.
export default function CleanupScreen() {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'attention' | 'all'>('attention');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<FixTarget | null>(null);
  const [openShared, setOpenShared] = useState<string | null>(null); // expanded "UPI Payment"-style group
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null); // group with a one-tap fix running

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: CLEANUP_KEY,
    queryFn: async () => apiFetch<CleanupResponse>('/transactions/cleanup', (await getToken())!),
    staleTime: 5 * 60 * 1000,
  });

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () =>
      apiFetch<{ id: string; name: string; icon: string }[]>('/transactions/categories', (await getToken())!),
    staleTime: 10 * 60 * 1000,
  });
  const catById = useMemo(() => new Map((categories ?? []).map(x => [x.id, x])), [categories]);

  const groups = useMemo(() => data?.groups ?? [], [data]);
  const { fine, markFine, unmark } = useLooksFine();
  const list = useMemo(() => visibleGroups(groups, tab, query, fine), [groups, tab, query, fine]);
  const flagged = useMemo(() => attentionCount(groups, fine), [groups, fine]);
  const flaggedEntries = useMemo(
    () => groups.filter(g => g.issues.length && !isFine(fine, g)).reduce((n, g) => n + g.count, 0),
    [groups, fine],
  );

  function looksFine(g: CleanupGroup) {
    hSelect();
    void markFine(g);
    toast.show(`“${g.merchant}” hidden from Needs attention`, {
      actionLabel: 'Undo',
      onAction: () => void unmark(g.merchant),
    });
  }

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: CLEANUP_KEY });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['tx-history'] });
  }

  async function applyFix(body: FixBody) {
    try {
      const res = await apiFetch<FixResult>('/transactions/cleanup/fix', (await getToken())!, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      hSuccess();
      setTarget(null);
      setPicked(new Set());
      refreshAll();
      toast.show(fixedMessage(res), {
        type: 'success',
        duration: 6000,
        actionLabel: 'Undo',
        onAction: () => void undo(res),
      });
    } catch (e) {
      hError();
      toast.show(e instanceof Error && e.message ? e.message : 'Couldn’t fix that. Try again.', { type: 'error' });
      throw e;
    }
  }

  async function undo(res: FixResult) {
    try {
      const r = await apiFetch<{ restored: number; skipped: number }>('/transactions/cleanup/undo', (await getToken())!, {
        method: 'POST',
        body: JSON.stringify(res.undo),
      });
      refreshAll();
      toast.show(undoneMessage(r), { type: 'success' });
    } catch {
      toast.show('Couldn’t undo. Please fix it by hand.', { type: 'error' });
    }
  }

  async function applySuggestion(g: CleanupGroup) {
    if (!g.suggestedCategoryId) return;
    hSelect();
    setBusy(g.merchant);
    try {
      await applyFix({ merchant: g.merchant, categoryId: g.suggestedCategoryId, remember: true });
    } catch { /* toast already shown */ } finally {
      setBusy(null);
    }
  }

  function openGroup(g: CleanupGroup) {
    hSelect();
    if (g.kind === 'generic') {
      setOpenShared(o => (o === g.merchant ? null : g.merchant));
      setPicked(new Set());
      return;
    }
    setTarget({ group: g });
  }

  function togglePick(id: string) {
    hSelect();
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function fixPicked(g: CleanupGroup) {
    const rows = (g.rows ?? []).filter(r => picked.has(r.id));
    if (!rows.length) return;
    setTarget({
      group: g,
      ids: rows.map(r => r.id),
      upiIds: [...new Set(rows.map(r => r.upiId).filter((x): x is string => !!x))],
    });
  }

  function renderGroup({ item: g }: { item: CleanupGroup }) {
    const open = openShared === g.merchant;
    const suggested = g.suggestedCategoryId ? catById.get(g.suggestedCategoryId) : undefined;
    const pickedHere = (g.rows ?? []).filter(r => picked.has(r.id)).length;
    return (
      <View style={styles.card}>
        <TouchableOpacity activeOpacity={0.7} onPress={() => openGroup(g)} accessibilityRole="button"
          accessibilityLabel={`${g.merchant}, ${g.count} entries. ${g.kind === 'generic' ? 'Show entries' : 'Fix'}`}>
          <View style={styles.cardTop}>
            <Text style={styles.name} numberOfLines={1}>{g.merchant}</Text>
            <Text style={styles.total}>{inr(g.total)}</Text>
          </View>
          <Text style={styles.meta}>
            {g.count} entr{g.count === 1 ? 'y' : 'ies'}{g.lastDate ? ` · last ${shortDate(g.lastDate)}` : ''}
            {g.kind === 'generic' ? ' · shared by different payees' : ''}
          </Text>
          {g.issues.length > 0 && (
            <View style={styles.issueRow}>
              {g.issues.map(i => (
                <View key={i} style={styles.issue}><Text style={styles.issueText}>{ISSUE_LABEL[i]}</Text></View>
              ))}
            </View>
          )}
          <Text style={styles.cats} numberOfLines={2}>
            {g.categories.map(x => `${x.icon ?? '📦'} ${x.name ?? 'Uncategorized'}${g.categories.length > 1 ? ` ${x.count}` : ''}`).join('  ·  ')}
          </Text>
          <Text style={styles.cta}>{g.kind === 'generic' ? (open ? 'Hide entries ▲' : 'Pick entries to fix ▼') : 'Tap to fix ›'}</Text>
        </TouchableOpacity>

        {suggested && g.kind !== 'generic' && (
          <View style={styles.suggestRow}>
            <Text style={styles.suggestText} numberOfLines={1}>✨ Looks like {suggested.icon} {suggested.name}</Text>
            <TouchableOpacity
              style={styles.suggestBtn}
              onPress={() => applySuggestion(g)}
              disabled={busy === g.merchant}
              accessibilityLabel={`File ${g.merchant} under ${suggested.name}`}
            >
              <Text style={styles.suggestBtnText}>{busy === g.merchant ? '…' : 'Use'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {g.issues.length > 0 && g.kind !== 'generic' && (
          isFine(fine, g) ? (
            <View style={styles.fineRow}>
              <Text style={styles.fineText}>✓ You marked this as fine</Text>
              <TouchableOpacity onPress={() => { hSelect(); void unmark(g.merchant); }}>
                <Text style={styles.fineLink}>Show in Needs attention</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={styles.fineRow} onPress={() => looksFine(g)}
              accessibilityLabel={`${g.merchant} looks fine, hide it`}>
              <Text style={styles.fineLink}>👍 Looks fine as it is</Text>
            </TouchableOpacity>
          )
        )}

        {open && (
          <View style={styles.rows}>
            {(g.rows ?? []).map(r => {
              const on = picked.has(r.id);
              const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
              return (
                <TouchableOpacity key={r.id} style={styles.row} onPress={() => togglePick(r.id)}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <View style={[styles.checkbox, on && { backgroundColor: c.primary, borderColor: c.primary }]}>
                    {on && <Text style={styles.checkMark}>✓</Text>}
                  </View>
                  {r.bank && <View style={[styles.bankDot, { backgroundColor: bankColor(r.bank.color).base }]} />}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowMain}>{shortDate(r.date)} · {inr(r.amount)}{cat ? ` · ${cat.icon}` : ''}</Text>
                    {(r.description || r.upiId) && (
                      <Text style={styles.rowNote} numberOfLines={1}>💬 {r.description || r.upiId}</Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
            {g.count > (g.rows?.length ?? 0) && (
              <Text style={styles.moreHint}>Showing the newest {g.rows?.length}. Fix these and the older ones show next.</Text>
            )}
            <TouchableOpacity
              style={[styles.fixPickedBtn, !pickedHere && styles.off]}
              disabled={!pickedHere}
              onPress={() => fixPicked(g)}
            >
              <Text style={styles.fixPickedText}>
                {pickedHere ? `Fix ${pickedHere} selected` : 'Tick the entries that are the same payee'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <View style={styles.head}>
        <Text style={styles.title}>🧹 Fix names & categories</Text>
        <Text style={styles.subtitle}>
          {data
            ? flagged
              ? `${flagged} name${flagged === 1 ? '' : 's'} need a look (${flaggedEntries} entries)`
              : 'All names look good ✓'
            : 'Finding names that look wrong…'}
        </Text>
        <View style={styles.tabs}>
          {([['attention', `Needs attention${data ? ` · ${flagged}` : ''}`], ['all', 'All names']] as const).map(([k, label]) => (
            <TouchableOpacity key={k} onPress={() => { hSelect(); setTab(k); }}
              style={[styles.tab, tab === k && styles.tabOn]} accessibilityState={{ selected: tab === k }}>
              <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search a name or UPI ID…"
          placeholderTextColor={c.textFaint}
          style={styles.search}
        />
      </View>

      {isLoading ? (
        <SkeletonList count={6} />
      ) : isError ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Couldn’t load your names.</Text>
          <TouchableOpacity onPress={() => refetch()}><Text style={styles.retry}>Try again</Text></TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={g => g.merchant}
          renderItem={renderGroup}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
          ListHeaderComponent={tab === 'all' && !query ? (
            <Text style={styles.tip}>Tip: rename a name to one you already have to merge them (e.g. “SWIGGY LTD” → “Swiggy”).</Text>
          ) : null}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyIcon}>{query ? '🔍' : '✨'}</Text>
              <Text style={styles.emptyText}>
                {query ? 'No names match that.' : tab === 'attention' ? 'Nothing needs fixing right now.' : 'No transactions yet.'}
              </Text>
            </View>
          }
        />
      )}

      <FixNameSheet
        target={target}
        categories={categories ?? []}
        allGroups={groups}
        onClose={() => setTarget(null)}
        onSave={applyFix}
      />
    </SafeAreaView>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  head: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
  title: { fontSize: 20, fontWeight: '800', color: c.text },
  subtitle: { fontSize: 13, color: c.textMuted, marginTop: 3 },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 12 },
  tab: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999,
    borderWidth: 1, borderColor: c.chipBorder, backgroundColor: c.chipBg,
  },
  tabOn: { backgroundColor: c.primary, borderColor: c.primary },
  tabText: { fontSize: 13, color: c.text, fontWeight: '600' },
  tabTextOn: { color: c.onColor },
  search: {
    marginTop: 10, borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: c.text, backgroundColor: c.inputBg,
  },
  list: { padding: 16, paddingTop: 8, paddingBottom: 40, gap: 10 },
  tip: { fontSize: 12, color: c.textMuted, marginBottom: 4 },
  card: { backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.cardBorder, padding: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, fontSize: 15.5, fontWeight: '700', color: c.text },
  total: { fontSize: 14, fontWeight: '700', color: c.text },
  meta: { fontSize: 12, color: c.textMuted, marginTop: 3 },
  issueRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  issue: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.warning },
  issueText: { fontSize: 11.5, color: c.text, fontWeight: '600' },
  cats: { fontSize: 12.5, color: c.textMuted, marginTop: 8 },
  cta: { fontSize: 12.5, color: c.primary, fontWeight: '700', marginTop: 8 },
  suggestRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.cardBorder,
  },
  suggestText: { flex: 1, fontSize: 13, color: c.text },
  suggestBtn: { backgroundColor: c.primary, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 },
  suggestBtnText: { color: c.onColor, fontWeight: '700', fontSize: 13 },
  rows: { marginTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.cardBorder, paddingTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  checkbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: c.textFaint,
    alignItems: 'center', justifyContent: 'center',
  },
  checkMark: { color: c.onColor, fontSize: 12, fontWeight: '800' },
  bankDot: { width: 8, height: 8, borderRadius: 4 },
  rowMain: { fontSize: 13.5, color: c.text, fontWeight: '600' },
  rowNote: { fontSize: 12, color: c.textMuted, marginTop: 1 },
  moreHint: { fontSize: 11.5, color: c.textFaint, marginTop: 4 },
  fixPickedBtn: { backgroundColor: c.primary, borderRadius: 12, paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  off: { opacity: 0.45 },
  fixPickedText: { color: c.onColor, fontWeight: '700', fontSize: 14 },
  fineRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10, paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.cardBorder,
  },
  fineText: { fontSize: 12.5, color: c.textMuted },
  fineLink: { fontSize: 12.5, color: c.primary, fontWeight: '700' },
  empty: { alignItems: 'center', paddingTop: 48, gap: 8 },
  emptyIcon: { fontSize: 36 },
  emptyText: { fontSize: 14, color: c.textMuted },
  retry: { fontSize: 14, color: c.primary, fontWeight: '700' },
});
