'use client';

import Link from 'next/link';
import { useDashboard } from '@/lib/useDashboard';
import { cardCls } from '@/components/ui';

// "Your Progress" — logging streak and achievement badges (🔒 until earned),
// plus the link to the full reports, as at the bottom of the phone's Home.
export default function ProgressCard() {
  const { data } = useDashboard();
  const s = data?.streaks;

  return (
    <div className="space-y-4">
      {s && (
        <section className={`${cardCls} p-6`} aria-label="Your progress">
          <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3">Your Progress</h3>
          <p className="font-semibold text-gray-900 dark:text-white">
            🔥 {s.currentStreak}-day streak
            {s.activeToday ? '' : ' · log today to keep it going'}
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Longest {s.longestStreak} days · {s.unlockedCount}/{s.total} badges earned
          </p>
          <div className="flex gap-3 overflow-x-auto mt-4 pb-1">
            {s.achievements.map(a => (
              <div
                key={a.key}
                title={a.unlocked ? a.title : `${a.title} — ${a.hint}`}
                className={`shrink-0 w-24 rounded-xl border px-2 py-3 text-center ${
                  a.unlocked
                    ? 'border-indigo-200 bg-indigo-50 dark:border-indigo-500/30 dark:bg-indigo-500/10'
                    : 'border-gray-200 dark:border-white/10 opacity-60'
                }`}
              >
                <div className="text-2xl">{a.unlocked ? a.icon : '🔒'}</div>
                <div className="text-[11px] leading-tight mt-1 text-gray-700 dark:text-gray-300 line-clamp-2">{a.title}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <Link
        href="/reports"
        className={`${cardCls} flex items-center justify-between px-6 py-4 font-semibold text-indigo-600 dark:text-indigo-300 hover:bg-gray-50 dark:hover:bg-white/5`}
      >
        <span>📈 View full reports</span>
        <span aria-hidden>›</span>
      </Link>
    </div>
  );
}
