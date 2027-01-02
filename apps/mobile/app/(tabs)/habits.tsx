import { useState, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
  PanResponder,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch } from '@/lib/api';
import AddHabitSheet, { type EditingHabit } from '@/components/AddHabitSheet';
import AppAlert from '@/components/AppAlert';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { habitColor } from '@/lib/habitColors';
import { hSelect } from '@/lib/haptics';
import { useToast } from '@/context/ToastContext';
import ErrorState from '@/components/ErrorState';
import { SkeletonCard } from '@/components/Skeleton';

// ─── Types ───────────────────────────────────────────────────────────────────
type CheckStatus = 'DONE' | 'PARTIAL' | null;

interface HabitRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  weeklyTarget: number;
  scheduleDays: number[];
  note: string | null;
  week: { day: string; status: CheckStatus }[];
  weekPercent: number;
  weeklyDone: number;
  currentStreak: number;
  longestStreak: number;
  today: CheckStatus;
}

// A habit put away with Archive (GET /habits/archived): off the board, history kept.
interface ArchivedHabit {
  id: string; name: string; icon: string; color: string;
  archivedAt: string; totalCheckins: number; longestStreak: number;
}

interface Board {
  weekStart: string;
  days: string[];
  todayIso: string;
  habits: HabitRow[];
  dailyScore: number;
  dailyDone: number;
  dailyDue: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const DAY_LETTERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Local calendar day as YYYY-MM-DD (NOT UTC — IST is +5:30, so toISOString would
// roll to the next day late evening). Built from local getters.
function localToday(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Shift an ISO day (YYYY-MM-DD) by n days.
function isoAddDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Label for the visible week: named for near weeks, date range further away.
function weekLabel(offset: number, days?: string[]): string {
  if (offset === 0) return 'This Week';
  if (offset === -1) return 'Last Week';
  if (offset === 1) return 'Next Week';
  if (!days || days.length < 7) return '…';
  const f = (iso: string) =>
    new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${f(days[0])} – ${f(days[6])}`;
}

// Tap cycle: empty → ✅ → 🟡 → empty.
function nextStatus(cur: CheckStatus): CheckStatus {
  if (cur === null) return 'DONE';
  if (cur === 'DONE') return 'PARTIAL';
  return null;
}

const SYMBOL: Record<'DONE' | 'PARTIAL', string> = { DONE: '✅', PARTIAL: '🟡' };

function scoreVerdict(score: number): { label: string; color: (c: Theme) => string } {
  if (score >= 85) return { label: '🔥 Elite', color: c => c.orange };
  if (score >= 70) return { label: '✅ Strong', color: c => c.success };
  if (score >= 50) return { label: '🟡 Showed up', color: c => c.warning };
  return { label: '⚠️ Recover', color: c => c.danger };
}

// ─── Screen ───────────────────────────────────────────────────────────────────
export default function HabitsScreen() {
  const { getToken } = useAuth();
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const today = useMemo(() => localToday(), []);
  const [showArchived, setShowArchived] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<HabitRow | null>(null);
  const [seeding, setSeeding] = useState(false);
  // Reorder mode: ▲▼ arrows on each board row instead of tap-to-edit.
  const [reordering, setReordering] = useState(false);
  // 0 = current week, -1 = last week, +1 = next week…
  const [weekOffset, setWeekOffset] = useState(0);
  const [alertData, setAlertData] = useState<{
    title: string; message: string;
    confirmLabel?: string; confirmDestructive?: boolean;
    onConfirm?: () => void;
  } | null>(null);

  const anchor = useMemo(() => isoAddDays(today, weekOffset * 7), [today, weekOffset]);

  const boardQuery = useQuery({
    queryKey: ['habits', today, anchor],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<Board>(`/habits?today=${today}&anchor=${anchor}`, token!);
    },
    // Ticks update the cache optimistically, so a short staleTime only causes
    // redundant refetches — 2 min matches the rest of the app.
    staleTime: 2 * 60 * 1000,
  });

  // Swipe left/right on the board to move between weeks. Claims the gesture
  // only for clearly-horizontal drags so cell taps and vertical scroll keep working.
  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 24 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_, g) => {
        if (g.dx <= -48) setWeekOffset(o => o + 1);      // swipe left → next week
        else if (g.dx >= 48) setWeekOffset(o => o - 1);  // swipe right → last week
      },
    }),
  ).current;

  const board = boardQuery.data;
  const habits = board?.habits ?? [];

  // Archived habits load only when the list is opened — or when the board is
  // empty, to tell "archived everything" apart from "never had any".
  // Key sits under ['habits'] so every invalidate() refreshes it too.
  const archivedQuery = useQuery({
    queryKey: ['habits', 'archived', today],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<ArchivedHabit[]>(`/habits/archived?today=${today}`, token!);
    },
    enabled: showArchived || (!!board && habits.length === 0),
    staleTime: 2 * 60 * 1000,
  });
  const archived = archivedQuery.data;

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['habits'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }); // habit ticks feed the dashboard streak
  }

  // Optimistically flip a cell, then persist. Server recomputes score on refetch.
  async function toggleCell(habit: HabitRow, day: string, cur: CheckStatus) {
    if (day > today) return; // can't do a habit in the future
    const next = nextStatus(cur);
    queryClient.setQueryData<Board>(['habits', today, anchor], prev => {
      if (!prev) return prev;
      return {
        ...prev,
        habits: prev.habits.map(h => {
          if (h.id !== habit.id) return h;
          return {
            ...h,
            week: h.week.map(w => (w.day === day ? { ...w, status: next } : w)),
            today: day === prev.todayIso ? next : h.today,
          };
        }),
      };
    });

    try {
      const token = await getToken();
      await apiFetch(`/habits/${habit.id}/checkin`, token!, {
        method: 'POST',
        body: JSON.stringify({ day, status: 'TOGGLE' }),
      });
    } catch {
      // Roll back by refetching the truth.
    } finally {
      invalidate();
    }
  }

  // Move a habit one row up/down. The new order is applied to every cached
  // week at once (so the board, the stats list and Home all follow), then saved.
  async function moveHabit(id: string, dir: -1 | 1) {
    const list = queryClient.getQueryData<Board>(['habits', today, anchor])?.habits ?? [];
    const from = list.findIndex(h => h.id === id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= list.length) return;
    const ids = list.map(h => h.id);
    [ids[from], ids[to]] = [ids[to], ids[from]];
    hSelect();
    queryClient.setQueriesData<Board>({ queryKey: ['habits'] }, prev => {
      if (!prev?.habits) return prev;
      const byId = new Map(prev.habits.map(h => [h.id, h]));
      const sorted = ids.map(i => byId.get(i)).filter((h): h is HabitRow => !!h);
      return { ...prev, habits: sorted };
    });
    try {
      const token = await getToken();
      await apiFetch('/habits/reorder', token!, { method: 'PATCH', body: JSON.stringify({ ids }) });
    } catch {
      setAlertData({ title: 'Error', message: 'Could not save the new order.' });
    } finally {
      invalidate();
    }
  }

  async function seedDefaults() {
    setSeeding(true);
    try {
      const token = await getToken();
      await apiFetch('/habits/seed-defaults', token!, { method: 'POST', body: JSON.stringify({}) });
      invalidate();
    } catch (err: any) {
      setAlertData({ title: 'Error', message: err?.message ?? 'Could not add starter habits.' });
    } finally {
      setSeeding(false);
    }
  }

  async function setArchivedFlag(id: string, isArchived: boolean) {
    const token = await getToken();
    await apiFetch(`/habits/${id}`, token!, { method: 'PATCH', body: JSON.stringify({ isArchived }) });
  }

  // Archive: off the board straight away, history kept, with Undo.
  async function archiveHabit(h: { id: string; name: string }) {
    hSelect();
    queryClient.setQueriesData<Board>({ queryKey: ['habits'] }, prev =>
      prev?.habits ? { ...prev, habits: prev.habits.filter(x => x.id !== h.id) } : prev);
    try {
      await setArchivedFlag(h.id, true);
      toast.show(`Archived "${h.name}" — history kept`, {
        actionLabel: 'Undo',
        onAction: () => { void restoreHabit(h, true); },
      });
    } catch {
      toast.show('Could not archive the habit.', { type: 'error' });
    } finally {
      invalidate();
    }
  }

  async function restoreHabit(h: { id: string; name: string }, quiet = false) {
    try {
      await setArchivedFlag(h.id, false);
      if (!quiet) toast.show(`Restored "${h.name}"`);
    } catch {
      toast.show('Could not restore the habit.', { type: 'error' });
    } finally {
      invalidate();
    }
  }

  // Long-press a habit → the safe option (Archive). Deleting for good is in
  // the habit's edit sheet or the Archived list.
  function askArchive(h: HabitRow) {
    setAlertData({
      title: 'Archive Habit',
      message: `Hide "${h.name}" from your board? Its history and streak days are kept, and you can restore it any time from Archived habits. To delete it for good, open the habit.`,
      confirmLabel: 'Archive',
      onConfirm: () => { void archiveHabit(h); },
    });
  }

  function deleteHabit(h: { id: string; name: string }, fromArchive = false) {
    setAlertData({
      title: 'Delete Habit',
      message: fromArchive
        ? `Delete "${h.name}" and all its check-ins for good? This cannot be undone, and days where this was your only activity drop out of your overall streak.`
        : `Delete "${h.name}" and all its check-ins? This cannot be undone. To hide it but keep its history and streak days, use Archive instead.`,
      confirmLabel: 'Delete',
      confirmDestructive: true,
      onConfirm: async () => {
        try {
          const token = await getToken();
          await apiFetch(`/habits/${h.id}`, token!, { method: 'DELETE' });
          invalidate();
        } catch {
          setAlertData({ title: 'Error', message: 'Failed to delete habit.' });
        }
      },
    });
  }

  const editingPayload: EditingHabit | null = editing ? {
    id: editing.id,
    name: editing.name,
    icon: editing.icon,
    color: editing.color,
    weeklyTarget: editing.weeklyTarget,
    scheduleDays: editing.scheduleDays,
    note: editing.note,
  } : null;

  const verdict = scoreVerdict(board?.dailyScore ?? 0);

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {sheetOpen && (
        <AddHabitSheet
          visible
          editing={editingPayload}
          onClose={() => { setSheetOpen(false); setEditing(null); }}
          onSuccess={() => { invalidate(); setSheetOpen(false); setEditing(null); }}
          onDelete={editing ? () => {
            const h = editing;
            setSheetOpen(false);
            setEditing(null);
            deleteHabit(h); // opens the confirm dialog
          } : undefined}
          onArchive={editing ? () => {
            const h = editing;
            setSheetOpen(false);
            setEditing(null);
            void archiveHabit(h);
          } : undefined}
        />
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={boardQuery.isRefetching && !boardQuery.isLoading} onRefresh={() => invalidate()} tintColor={c.primary} />}
      >
        {boardQuery.isLoading ? (
          <View style={{ gap: 10 }}>{[1, 2, 3].map(i => <SkeletonCard key={i} />)}</View>
        ) : boardQuery.isError && !board ? (
          <ErrorState what="your habits" onRetry={() => boardQuery.refetch()} />
        ) : (
          <>
            {/* ── Daily Scoreboard ─────────────────────────────────────── */}
            <View style={styles.scoreCard}>
              <View style={styles.scoreTop}>
                <View>
                  <Text style={styles.scoreLabel}>Today's Score</Text>
                  <Text style={styles.scoreValue}>{board?.dailyScore ?? 0}<Text style={styles.scoreOf}> / 100</Text></Text>
                </View>
                <View style={styles.verdictPill}>
                  <Text style={[styles.verdictText, { color: verdict.color(c) }]}>{verdict.label}</Text>
                </View>
              </View>
              <View style={styles.scoreTrack}>
                <View style={[styles.scoreFill, { width: `${board?.dailyScore ?? 0}%`, backgroundColor: verdict.color(c) }]} />
              </View>
              <Text style={styles.scoreHint}>
                {board ? `${board.dailyDone}/${board.dailyDue} habits done today` : ''}
              </Text>
            </View>

            {habits.length === 0 && (archived?.length ?? 0) > 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>🗄️ All your habits are archived</Text>
                <Text style={styles.emptyHint}>Restore one from Archived habits below, or add a new one.</Text>
                <TouchableOpacity style={styles.seedBtn} onPress={() => { setEditing(null); setSheetOpen(true); }}>
                  <Text style={styles.seedBtnText}>+ Add habit</Text>
                </TouchableOpacity>
              </View>
            ) : habits.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>No habits yet.</Text>
                <Text style={styles.emptyHint}>Start with the 7 Life OS habits, or add your own.</Text>
                <TouchableOpacity style={styles.seedBtn} onPress={seedDefaults} disabled={seeding}>
                  {seeding
                    ? <ActivityIndicator color={c.onColor} />
                    : <Text style={styles.seedBtnText}>✨ Add starter habits</Text>}
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {/* ── Weekly Board ───────────────────────────────────────── */}
                <View style={styles.sectionHeader}>
                  <View style={styles.weekNav}>
                    <TouchableOpacity style={styles.weekNavBtn} onPress={() => setWeekOffset(o => o - 1)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Previous week">
                      <Text style={styles.weekNavArrow}>‹</Text>
                    </TouchableOpacity>
                    {/* Tap the label to jump back to the current week */}
                    <TouchableOpacity onPress={() => setWeekOffset(0)} accessibilityRole="button" accessibilityHint="Jumps back to this week">
                      <Text style={styles.sectionTitle}>{weekLabel(weekOffset, board?.days)}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.weekNavBtn} onPress={() => setWeekOffset(o => o + 1)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Next week">
                      <Text style={styles.weekNavArrow}>›</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.headerBtns}>
                    {habits.length > 1 && (
                      <TouchableOpacity
                        style={[styles.reorderBtn, reordering && styles.reorderBtnOn]}
                        onPress={() => setReordering(r => !r)}
                      >
                        <Text style={[styles.reorderBtnText, reordering && styles.reorderBtnTextOn]}>
                          {reordering ? 'Done' : '⇅ Reorder'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={styles.addBtn} onPress={() => { setEditing(null); setSheetOpen(true); }}>
                      <Text style={styles.addBtnText}>+ Add</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.boardCard} {...panResponder.panHandlers}>
                  {/* Header row: weekday letters, today highlighted */}
                  <View style={styles.boardRow}>
                    <View style={styles.labelCell} />
                    {(board?.days ?? []).map((day, i) => {
                      const isToday = day === board?.todayIso;
                      return (
                        <View key={day} style={styles.dayCell}>
                          <Text style={[styles.dayLetter, isToday && styles.dayLetterToday]}>{DAY_LETTERS[i]}</Text>
                          <Text style={[styles.dayNum, isToday && styles.dayLetterToday]}>{day.slice(8)}</Text>
                        </View>
                      );
                    })}
                  </View>

                  {/* One row per habit */}
                  {habits.map((h, idx) => {
                    const col = habitColor(h.color);
                    return (
                      <View key={h.id} style={styles.boardRow}>
                        <TouchableOpacity
                          style={[styles.labelCell, reordering && styles.labelCellReorder]}
                          onPress={() => { if (!reordering) { setEditing(h); setSheetOpen(true); } }}
                          onLongPress={() => { if (!reordering) askArchive(h); }}
                          activeOpacity={reordering ? 1 : 0.6}
                        >
                          <Text style={styles.habitIcon}>{h.icon}</Text>
                          <Text style={styles.habitName} numberOfLines={1}>{h.name}</Text>
                        </TouchableOpacity>
                        {reordering && (
                          <View style={styles.moveBtns}>
                            <TouchableOpacity
                              style={[styles.moveBtn, idx === 0 && styles.moveBtnOff]}
                              disabled={idx === 0}
                              onPress={() => moveHabit(h.id, -1)}
                              hitSlop={{ top: 6, bottom: 2, left: 6, right: 6 }}
                            >
                              <Text style={styles.moveArrow}>▲</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.moveBtn, idx === habits.length - 1 && styles.moveBtnOff]}
                              disabled={idx === habits.length - 1}
                              onPress={() => moveHabit(h.id, 1)}
                              hitSlop={{ top: 2, bottom: 6, left: 6, right: 6 }}
                            >
                              <Text style={styles.moveArrow}>▼</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                        {h.week.map(w => {
                          const isToday = w.day === board?.todayIso;
                          const isFuture = w.day > today;
                          return (
                            <TouchableOpacity
                              key={w.day}
                              style={[
                                styles.checkCell,
                                isToday && styles.checkCellToday,
                                w.status && { backgroundColor: col.soft },
                                isFuture && styles.checkCellFuture,
                              ]}
                              activeOpacity={isFuture ? 1 : 0.6}
                              disabled={isFuture}
                              onPress={() => toggleCell(h, w.day, w.status)}
                            >
                              <Text style={styles.checkMark}>{w.status ? SYMBOL[w.status] : ''}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    );
                  })}
                </View>

                {/* ── Per-habit stats (tap a card to edit that habit) ──────── */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Streaks & Progress</Text>
                  <Text style={styles.sectionHint}>tap a habit to edit</Text>
                </View>

                {habits.map(h => {
                  const col = habitColor(h.color);
                  const targetPct = Math.min(100, (h.weeklyDone / h.weeklyTarget) * 100);
                  return (
                    <TouchableOpacity
                      key={h.id}
                      style={styles.statCard}
                      activeOpacity={0.7}
                      onPress={() => { setEditing(h); setSheetOpen(true); }}
                    >
                      <View style={styles.statHeader}>
                        <View style={[styles.statIconBox, { backgroundColor: col.soft }]}>
                          <Text style={styles.statIcon}>{h.icon}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.statName}>{h.name}</Text>
                          <Text style={styles.statSub}>
                            {h.weeklyDone}/{h.weeklyTarget} this week · {h.weekPercent}%
                          </Text>
                        </View>
                        <View style={styles.streakBox}>
                          <Text style={styles.streakNum}>🔥 {h.currentStreak}</Text>
                          <Text style={styles.streakBest}>best {h.longestStreak}</Text>
                        </View>
                        <Text style={styles.editHint}>✎</Text>
                      </View>
                      <View style={styles.statTrack}>
                        <View style={[styles.statFill, { width: `${targetPct}%`, backgroundColor: col.base }]} />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
            {/* ── Archived habits (history kept; restore or delete for good) ── */}
            {board && (
              <View style={styles.archivedWrap}>
                <TouchableOpacity
                  style={styles.archivedToggle}
                  onPress={() => { hSelect(); setShowArchived(s => !s); }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showArchived }}
                >
                  <Text style={styles.archivedToggleText}>
                    {showArchived ? '▾' : '▸'}  🗄️ Archived habits{archived ? ` (${archived.length})` : ''}
                  </Text>
                </TouchableOpacity>
                {showArchived && (
                  !archived ? (
                    <ActivityIndicator color={c.primary} style={{ marginTop: 8 }} />
                  ) : archived.length === 0 ? (
                    <Text style={styles.archivedEmpty}>
                      Nothing archived. Open a habit and tap 🗄️ Archive to hide it without losing its history.
                    </Text>
                  ) : (
                    archived.map(a => (
                      <View key={a.id} style={styles.archivedRow}>
                        <View style={[styles.statIconBox, { backgroundColor: habitColor(a.color).soft, opacity: 0.75 }]}>
                          <Text style={styles.statIcon}>{a.icon}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.statName} numberOfLines={1}>{a.name}</Text>
                          <Text style={styles.statSub}>
                            {a.totalCheckins} check-in{a.totalCheckins === 1 ? '' : 's'} · best {a.longestStreak} · archived{' '}
                            {new Date(a.archivedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </Text>
                        </View>
                        <TouchableOpacity style={styles.restoreBtn} onPress={() => { hSelect(); void restoreHabit(a); }}>
                          <Text style={styles.restoreText}>Restore</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => deleteHabit(a, true)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel={`Delete ${a.name} for good`}
                        >
                          <Text style={styles.archivedDelete}>🗑️</Text>
                        </TouchableOpacity>
                      </View>
                    ))
                  )
                )}
              </View>
            )}
            <View style={{ height: 24 }} />
          </>
        )}
      </ScrollView>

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
  scroll: { flex: 1 },
  content: { padding: 16, gap: 10, paddingBottom: 32 },

  // score card
  scoreCard: {
    backgroundColor: c.card, borderRadius: 16, padding: 16,
    borderWidth: 1, borderColor: c.cardBorder,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  scoreTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  scoreLabel: { fontSize: 12, color: c.textMuted, fontWeight: '600' },
  scoreValue: { fontSize: 32, fontWeight: '800', color: c.text, marginTop: 2 },
  scoreOf: { fontSize: 15, fontWeight: '600', color: c.textFaint },
  verdictPill: { backgroundColor: c.chipBg, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  verdictText: { fontSize: 13, fontWeight: '700' },
  scoreTrack: { height: 10, backgroundColor: c.track, borderRadius: 99, overflow: 'hidden', marginTop: 12 },
  scoreFill: { height: '100%', borderRadius: 99 },
  scoreHint: { fontSize: 11, color: c.textFaint, marginTop: 6 },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: c.text },
  sectionHint: { fontSize: 11, color: c.textFaint },
  editHint: { fontSize: 14, color: c.textFaint, marginLeft: 8 },
  weekNav: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  weekNavBtn: {
    width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.cardBorder,
  },
  weekNavArrow: { fontSize: 16, lineHeight: 18, color: c.textMuted, fontWeight: '700' },
  headerBtns: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reorderBtn: {
    borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6,
    backgroundColor: c.chipBg, borderWidth: 1, borderColor: c.cardBorder,
  },
  reorderBtnOn: { backgroundColor: c.primary, borderColor: c.primary },
  reorderBtnText: { fontSize: 13, fontWeight: '700', color: c.textMuted },
  reorderBtnTextOn: { color: c.onColor },
  moveBtns: { flexDirection: 'column', marginRight: 4 },
  moveBtn: { paddingHorizontal: 5, paddingVertical: 1 },
  moveBtnOff: { opacity: 0.25 },
  moveArrow: { fontSize: 11, color: c.primary },
  addBtn: { backgroundColor: c.primary, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 6 },
  addBtnText: { color: c.onColor, fontSize: 13, fontWeight: '700' },

  archivedWrap: { marginTop: 18 },
  archivedToggle: { paddingVertical: 8 },
  archivedToggleText: { fontSize: 13, fontWeight: '700', color: c.textMuted },
  archivedEmpty: { fontSize: 12, color: c.textFaint, marginTop: 4 },
  archivedRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.card,
    borderRadius: 14, padding: 12, borderWidth: 1, borderColor: c.cardBorder, marginTop: 8,
  },
  restoreBtn: { borderWidth: 1, borderColor: c.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  restoreText: { color: c.primary, fontSize: 12, fontWeight: '700' },
  archivedDelete: { fontSize: 16, paddingHorizontal: 2 },
  emptyCard: { backgroundColor: c.card, borderRadius: 14, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: c.cardBorder, marginTop: 4 },
  emptyText: { fontSize: 15, color: c.text, fontWeight: '700' },
  emptyHint: { fontSize: 12, color: c.textFaint, marginTop: 4, textAlign: 'center' },
  seedBtn: { backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12, marginTop: 16 },
  seedBtnText: { color: c.onColor, fontSize: 14, fontWeight: '700' },

  // weekly board
  boardCard: {
    backgroundColor: c.card, borderRadius: 14, padding: 10,
    borderWidth: 1, borderColor: c.cardBorder,
  },
  boardRow: { flexDirection: 'row', alignItems: 'center' },
  labelCell: { width: 84, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingRight: 4 },
  labelCellReorder: { width: 70 },
  habitIcon: { fontSize: 13 },
  habitName: { fontSize: 11, color: c.text, fontWeight: '600', flex: 1 },
  dayCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dayLetter: { fontSize: 11, color: c.textFaint, fontWeight: '700' },
  dayNum: { fontSize: 11, color: c.textFaint },
  dayLetterToday: { color: c.primary },
  checkCell: {
    flex: 1, aspectRatio: 1, maxHeight: 38, marginHorizontal: 2, marginVertical: 2,
    borderRadius: 8, borderWidth: 1, borderColor: c.cardBorder,
    alignItems: 'center', justifyContent: 'center', backgroundColor: c.chipBg,
  },
  checkCellToday: { borderColor: c.primary, borderWidth: 1.5 },
  checkCellFuture: { opacity: 0.35 },
  checkMark: { fontSize: 14 },

  // stat cards
  statCard: {
    backgroundColor: c.card, borderRadius: 14, padding: 12,
    borderWidth: 1, borderColor: c.cardBorder,
  },
  statHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statIconBox: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  statIcon: { fontSize: 16 },
  statName: { fontSize: 14, fontWeight: '700', color: c.text },
  statSub: { fontSize: 11, color: c.textFaint, marginTop: 1 },
  streakBox: { alignItems: 'flex-end' },
  streakNum: { fontSize: 14, fontWeight: '800', color: c.text },
  streakBest: { fontSize: 11, color: c.textFaint },
  statTrack: { height: 6, backgroundColor: c.track, borderRadius: 99, overflow: 'hidden', marginTop: 10 },
  statFill: { height: '100%', borderRadius: 99 },
});
