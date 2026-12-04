'use client';

import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { type Board, type CheckStatus, type HabitRow, boardKey, localToday } from '@/lib/habits';
import { cardCls } from '@/components/ui';

// Dashboard card: tick off today's habits without leaving the dashboard.
// Same cache entry as the Habits page's current week, so ticks show in both.
export default function HabitsTodayCard() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const today = localToday();
  const key = boardKey(today, today);
  const dow = new Date().getDay();

  const { data: board, isLoading } = useQuery<Board>({
    queryKey: key,
    queryFn: async () => apiFetch(`/habits?today=${today}&anchor=${today}`, (await getToken())!),
    staleTime: 60 * 1000,
  });

  const all = board?.habits ?? [];
  const due = all.filter(h => h.scheduleDays.includes(dow));
  const done = due.filter(h => h.today === 'DONE').length;

  // Two-state from here: not done → DONE, anything marked → cleared.
  async function toggle(h: HabitRow) {
    const marked = h.today !== null;
    const next: CheckStatus = marked ? null : 'DONE';
    if (!marked && due.filter(x => x.id !== h.id && x.today !== 'DONE').length === 0) {
      toast.show('🔥 All habits done for today. Nice streak!', { type: 'success' });
    }
    qc.setQueryData<Board>(key, prev => prev && { ...prev, habits: prev.habits.map(x => (x.id === h.id ? { ...x, today: next } : x)) });
    try {
      await apiFetch(`/habits/${h.id}/checkin`, (await getToken())!, {
        method: 'POST', body: JSON.stringify({ day: today, status: marked ? 'NONE' : 'DONE' }),
      });
    } catch {
      toast.show('Couldn’t save that tick.', { type: 'error' });
    } finally {
      qc.invalidateQueries({ queryKey: ['habits'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    }
  }

  if (isLoading) return <div className={`${cardCls} h-40 animate-pulse`} />;

  if (all.length === 0) {
    return (
      <Link href="/habits" className={`${cardCls} p-5 flex items-center gap-3 hover:border-indigo-200`}>
        <span className="text-2xl">🌱</span>
        <span className="flex-1 font-semibold text-gray-900 dark:text-white">Build a daily habit</span>
        <span className="text-gray-400">›</span>
      </Link>
    );
  }

  return (
    <div className={`${cardCls} p-5`}>
      <div className="flex items-center justify-between">
        <Link href="/habits" className="font-bold text-gray-900 dark:text-white hover:underline">🎯 Today’s habits</Link>
        {due.length > 0 && <span className={`font-extrabold ${done > 0 ? 'text-emerald-600' : 'text-gray-400'}`}>{done}<span className="text-xs text-gray-400"> / {due.length}</span></span>}
      </div>
      {due.length === 0 ? (
        <p className="text-sm text-gray-500 mt-3">Nothing scheduled today. Enjoy the rest 🎉</p>
      ) : (
        <>
          <div className="h-1.5 rounded-full bg-gray-100 dark:bg-white/10 mt-3 overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${(done / due.length) * 100}%` }} />
          </div>
          <div className="mt-3 space-y-1">
            {due.map(h => {
              const isDone = h.today !== null;
              return (
                <button key={h.id} onClick={() => toggle(h)} className="w-full flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-gray-50 dark:hover:bg-white/5 text-left">
                  <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs ${isDone ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 dark:border-gray-600'}`}>
                    {isDone ? '✓' : ''}
                  </span>
                  <span>{h.icon}</span>
                  <span className={`text-sm ${isDone ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-200'}`}>{h.name}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
