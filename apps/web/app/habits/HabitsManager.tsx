'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import {
  type Board, type CheckStatus, type HabitRow, boardKey, habitColor, HABIT_COLORS, isoAddDays, localToday, nextStatus,
} from '@/lib/habits';
import {
  cardCls, ConfirmDialog, type ConfirmData, ghostBtn, inputCls, labelCls, Modal, PageHeader, primaryBtn, SlowSaveHint,
} from '@/components/ui';

// Web version of the mobile Habits screen: daily score, a weekly board you can
// tick (✅ / 🟡), week navigation, reorder, and per-habit streaks.

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SYMBOL: Record<'DONE' | 'PARTIAL', string> = { DONE: '✅', PARTIAL: '🟡' };

function weekLabel(offset: number, days?: string[]) {
  if (offset === 0) return 'This week';
  if (offset === -1) return 'Last week';
  if (offset === 1) return 'Next week';
  if (!days || days.length < 7) return '…';
  const f = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${f(days[0])} – ${f(days[6])}`;
}

function verdict(score: number) {
  if (score >= 85) return { label: '🔥 Elite', color: '#f97316' };
  if (score >= 70) return { label: '✅ Strong', color: '#22c55e' };
  if (score >= 50) return { label: '🟡 Showed up', color: '#f59e0b' };
  return { label: '⚠️ Recover', color: '#ef4444' };
}

export default function HabitsManager() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const today = useMemo(() => localToday(), []);
  const [weekOffset, setWeekOffset] = useState(0);
  const [reordering, setReordering] = useState(false);
  const [form, setForm] = useState<{ editing: HabitRow | null } | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  const anchor = isoAddDays(today, weekOffset * 7);
  const key = boardKey(today, anchor);
  const { data: board, isLoading } = useQuery<Board>({
    queryKey: key,
    queryFn: async () => apiFetch(`/habits?today=${today}&anchor=${anchor}`, (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });
  const habits = board?.habits ?? [];

  function invalidate() {
    qc.invalidateQueries({ queryKey: ['habits'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] }); // ticks feed the streak
  }

  // Flip the cell straight away, then save; the refetch brings the new score.
  async function toggleCell(h: HabitRow, day: string, cur: CheckStatus) {
    if (day > today) return;
    const next = nextStatus(cur);
    qc.setQueryData<Board>(key, prev => prev && {
      ...prev,
      habits: prev.habits.map(x => x.id !== h.id ? x : {
        ...x,
        week: x.week.map(w => (w.day === day ? { ...w, status: next } : w)),
        today: day === prev.todayIso ? next : x.today,
      }),
    });
    try {
      await apiFetch(`/habits/${h.id}/checkin`, (await getToken())!, { method: 'POST', body: JSON.stringify({ day, status: 'TOGGLE' }) });
    } catch {
      toast.show('Couldn’t save that tick. Showing the saved state.', { type: 'error' });
    } finally {
      invalidate();
    }
  }

  async function move(id: string, dir: -1 | 1) {
    const from = habits.findIndex(h => h.id === id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= habits.length) return;
    const ids = habits.map(h => h.id);
    [ids[from], ids[to]] = [ids[to], ids[from]];
    qc.setQueriesData<Board>({ queryKey: ['habits'] }, prev => {
      if (!prev?.habits) return prev;
      const byId = new Map(prev.habits.map(h => [h.id, h]));
      return { ...prev, habits: ids.map(i => byId.get(i)).filter((h): h is HabitRow => !!h) };
    });
    try {
      await apiFetch('/habits/reorder', (await getToken())!, { method: 'PATCH', body: JSON.stringify({ ids }) });
    } catch {
      toast.show('Couldn’t save the new order.', { type: 'error' });
    } finally {
      invalidate();
    }
  }

  async function seed() {
    setSeeding(true);
    try {
      await apiFetch('/habits/seed-defaults', (await getToken())!, { method: 'POST', body: JSON.stringify({}) });
      invalidate();
      toast.show('Starter habits added', { type: 'success' });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Couldn’t add starter habits.', { type: 'error' });
    } finally {
      setSeeding(false);
    }
  }

  function remove(h: HabitRow) {
    setForm(null);
    setConfirm({
      title: 'Delete habit', icon: '🗑️', confirmLabel: 'Delete', destructive: true,
      message: `Delete "${h.name}" and all its check-ins? This cannot be undone.`,
      onConfirm: async () => {
        try {
          await apiFetch(`/habits/${h.id}`, (await getToken())!, { method: 'DELETE' });
          invalidate();
          toast.show(`Deleted “${h.name}”`, { type: 'success' });
        } catch {
          toast.show('Couldn’t delete the habit.', { type: 'error' });
        }
      },
    });
  }

  const v = verdict(board?.dailyScore ?? 0);

  return (
    <>
      <PageHeader
        title="Habits"
        subtitle="Tick today’s habits, keep your streaks, and see the week at a glance."
        action={<button onClick={() => setForm({ editing: null })} className={primaryBtn}>＋ Add habit</button>}
      />

      {isLoading && <p className="text-gray-400 text-sm">Loading…</p>}

      {board && (
        <div className={`${cardCls} p-5 mb-6 max-w-xl`}>
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs font-semibold text-gray-500">Today&apos;s score</p>
              <p className="text-4xl font-extrabold text-gray-900 dark:text-white">{board.dailyScore}<span className="text-base text-gray-400"> / 100</span></p>
            </div>
            <span className="text-sm font-bold" style={{ color: v.color }}>{v.label}</span>
          </div>
          <div className="h-2 rounded-full bg-gray-100 dark:bg-white/10 mt-3 overflow-hidden">
            <div className="h-full rounded-full transition-all" style={{ width: `${board.dailyScore}%`, backgroundColor: v.color }} />
          </div>
          <p className="text-xs text-gray-500 mt-2">{board.dailyDone}/{board.dailyDue} habits done today</p>
        </div>
      )}

      {board && habits.length === 0 && (
        <div className={`${cardCls} p-8 text-center max-w-xl`}>
          <p className="text-4xl">🌱</p>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white mt-2">No habits yet</h3>
          <p className="text-sm text-gray-500 mt-1">Start with the 7 Life OS habits, or add your own.</p>
          <button onClick={seed} disabled={seeding} className={`mt-4 ${primaryBtn}`}>{seeding ? 'Adding…' : '✨ Add starter habits'}</button>
        </div>
      )}

      {habits.length > 0 && board && (
        <>
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <button onClick={() => setWeekOffset(o => o - 1)} className="w-8 h-8 rounded-full hover:bg-gray-100 dark:hover:bg-white/10 text-lg" aria-label="Previous week">‹</button>
              <button onClick={() => setWeekOffset(0)} className="font-bold text-gray-900 dark:text-white min-w-32" title="Back to this week">
                {weekLabel(weekOffset, board.days)}
              </button>
              <button onClick={() => setWeekOffset(o => o + 1)} className="w-8 h-8 rounded-full hover:bg-gray-100 dark:hover:bg-white/10 text-lg" aria-label="Next week">›</button>
            </div>
            {habits.length > 1 && (
              <button onClick={() => setReordering(r => !r)} className={`px-3 py-1.5 rounded-full text-sm border ${reordering ? 'border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15' : 'border-gray-200 dark:border-white/10 text-gray-500'}`}>
                {reordering ? 'Done' : '⇅ Reorder'}
              </button>
            )}
          </div>

          <div className={`${cardCls} p-3 overflow-x-auto mb-8`}>
            <table className="w-full border-separate border-spacing-1">
              <thead>
                <tr>
                  <th />
                  {board.days.map((d, i) => (
                    <th key={d} className={`text-xs font-semibold ${d === board.todayIso ? 'text-indigo-600 dark:text-indigo-300' : 'text-gray-400'}`}>
                      {DAY_NAMES[i]}<br /><span className="text-[11px]">{d.slice(8)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {habits.map((h, idx) => {
                  const col = habitColor(h.color);
                  return (
                    <tr key={h.id}>
                      <td className="pr-2 min-w-40">
                        <div className="flex items-center gap-2">
                          {reordering && (
                            <span className="flex flex-col text-[10px] leading-none">
                              <button disabled={idx === 0} onClick={() => move(h.id, -1)} className="disabled:opacity-20 px-1" aria-label={`Move ${h.name} up`}>▲</button>
                              <button disabled={idx === habits.length - 1} onClick={() => move(h.id, 1)} className="disabled:opacity-20 px-1" aria-label={`Move ${h.name} down`}>▼</button>
                            </span>
                          )}
                          <button onClick={() => !reordering && setForm({ editing: h })} className="flex items-center gap-2 text-left min-w-0" title="Edit habit">
                            <span>{h.icon}</span>
                            <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{h.name}</span>
                          </button>
                        </div>
                      </td>
                      {h.week.map(w => {
                        const future = w.day > today;
                        const isToday = w.day === board.todayIso;
                        return (
                          <td key={w.day} className="text-center">
                            <button
                              disabled={future}
                              onClick={() => toggleCell(h, w.day, w.status)}
                              aria-label={`${h.name} on ${w.day}: ${w.status ?? 'not done'}`}
                              className={`w-10 h-10 rounded-xl border text-lg transition-colors ${isToday ? 'border-indigo-400' : 'border-gray-100 dark:border-white/10'} ${future ? 'opacity-30 cursor-not-allowed' : 'hover:border-indigo-300'}`}
                              style={w.status ? { backgroundColor: col.soft } : undefined}
                            >
                              {w.status ? SYMBOL[w.status] : ''}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[11px] text-gray-400 px-1 pt-1">Click a box: ✅ done → 🟡 partly → empty. Future days are locked.</p>
          </div>

          <h2 className="font-bold text-gray-900 dark:text-white mb-3">Streaks &amp; progress</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {habits.map(h => {
              const col = habitColor(h.color);
              const pct = Math.min(100, (h.weeklyDone / h.weeklyTarget) * 100);
              return (
                <button key={h.id} onClick={() => setForm({ editing: h })} className={`${cardCls} p-4 text-left hover:border-indigo-200`}>
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl flex items-center justify-center text-xl" style={{ backgroundColor: col.soft }}>{h.icon}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 dark:text-white truncate">{h.name}</p>
                      <p className="text-xs text-gray-500">{h.weeklyDone}/{h.weeklyTarget} this week · {h.weekPercent}%</p>
                    </div>
                    <div className="text-right">
                      <p className="font-extrabold text-orange-500">🔥 {h.currentStreak}</p>
                      <p className="text-[11px] text-gray-400">best {h.longestStreak}</p>
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 dark:bg-white/10 mt-3 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: col.base }} />
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      {form && (
        <HabitForm
          editing={form.editing}
          onClose={() => setForm(null)}
          onDelete={form.editing ? () => remove(form.editing!) : undefined}
          onSaved={msg => { setForm(null); invalidate(); toast.show(msg, { type: 'success' }); }}
        />
      )}
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}

const ICONS = ['✅', '💪', '📖', '🤖', '🗣️', '📈', '🎬', '😴', '🧘', '💧', '🏃', '🎯', '🎨', '🎸'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // index 0=Sun … 6=Sat

function HabitForm({ editing, onClose, onSaved, onDelete }: {
  editing: HabitRow | null; onClose: () => void; onSaved: (msg: string) => void; onDelete?: () => void;
}) {
  const { getToken } = useAuth();
  const [name, setName] = useState(editing?.name ?? '');
  const [icon, setIcon] = useState(editing?.icon ?? '✅');
  const [color, setColor] = useState(editing?.color ?? 'indigo');
  const [weeklyTarget, setWeeklyTarget] = useState(editing?.weeklyTarget ?? 7);
  const [days, setDays] = useState<number[]>(editing?.scheduleDays ?? [0, 1, 2, 3, 4, 5, 6]);
  const [note, setNote] = useState(editing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Give your habit a name.'); return; }
    if (days.length === 0) { setError('Select at least one day for this habit.'); return; }
    setSaving(true);
    setError('');
    try {
      const body = { name: name.trim(), icon, color, weeklyTarget, scheduleDays: days, note: note.trim() || (editing ? null : undefined) };
      const token = (await getToken())!;
      if (editing) await apiFetch(`/habits/${editing.id}`, token, { method: 'PATCH', body: JSON.stringify(body) });
      else await apiFetch('/habits', token, { method: 'POST', body: JSON.stringify(body) });
      onSaved(editing ? `Saved “${name.trim()}”` : `Added “${name.trim()}”`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t save the habit.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={editing ? 'Edit habit' : 'New habit'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className={labelCls}>Name</label>
          <input autoFocus className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Read 20 pages" maxLength={120} />
        </div>
        <div>
          <label className={labelCls}>Icon</label>
          <div className="flex flex-wrap gap-1.5">
            {ICONS.map(i => (
              <button key={i} type="button" onClick={() => setIcon(i)} aria-label={`Icon ${i}`}
                className={`w-10 h-10 rounded-xl text-xl border ${icon === i ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15' : 'border-gray-200 dark:border-gray-600'}`}>{i}</button>
            ))}
          </div>
        </div>
        <div>
          <label className={labelCls}>Colour</label>
          <div className="flex gap-2">
            {Object.entries(HABIT_COLORS).map(([k, c]) => (
              <button key={k} type="button" onClick={() => setColor(k)} aria-label={`Colour ${k}`}
                className={`w-8 h-8 rounded-full border-2 ${color === k ? 'border-gray-900 dark:border-white' : 'border-transparent'}`} style={{ backgroundColor: c.base }} />
            ))}
          </div>
        </div>
        <div>
          <label className={labelCls}>Planned days</label>
          <div className="flex gap-1.5">
            {WEEKDAYS.map((d, i) => (
              <button key={d} type="button"
                onClick={() => setDays(p => (p.includes(i) ? p.filter(x => x !== i) : [...p, i].sort()))}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold border ${days.includes(i) ? 'border-indigo-500 bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-200' : 'border-gray-200 dark:border-gray-600 text-gray-400'}`}>{d}</button>
            ))}
          </div>
        </div>
        <div>
          <label className={labelCls}>Weekly target: {weeklyTarget} day{weeklyTarget === 1 ? '' : 's'} a week counts as on track</label>
          <input type="range" min={1} max={7} value={weeklyTarget} onChange={e => setWeeklyTarget(Number(e.target.value))} className="w-full accent-indigo-600" />
        </div>
        <div>
          <label className={labelCls}>Note <span className="text-gray-300">(optional)</span></label>
          <input className={inputCls} value={note} onChange={e => setNote(e.target.value)} maxLength={300} />
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex gap-3">
          {onDelete && <button type="button" onClick={onDelete} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-rose-500 border border-rose-200 dark:border-rose-500/30">Delete</button>}
          <button type="button" onClick={onClose} className={`flex-1 ${ghostBtn}`}>Cancel</button>
          <button type="submit" disabled={saving} className={`flex-1 ${primaryBtn}`}>{saving ? 'Saving…' : editing ? 'Save' : 'Add habit'}</button>
        </div>
        {saving && <SlowSaveHint />}
      </form>
    </Modal>
  );
}
