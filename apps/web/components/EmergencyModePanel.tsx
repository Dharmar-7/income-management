'use client';

import Link from 'next/link';
import { useSafetyNet, useFirstWeekPlan, useEmergencyMode, formatINR, formatMonths } from '@/lib/safetyNet';
import { FIRST_WEEK_TASK_COUNT } from '@/components/FirstWeekChecklist';
import { runwayTone } from '@/components/runwayTone';
import { useJobFinder } from '@/lib/explore';

// The survival view that leads the dashboard while Emergency Mode is on (the
// switch is in Settings): the runway, the monthly essentials to cover and
// first-week plan progress. Renders nothing — and loads nothing — when off.
// "Keep applying" (to Jobs) shows when the Job Finder is on, like the phone.
export default function EmergencyModePanel() {
  const { enabled } = useEmergencyMode();
  return enabled ? <Panel /> : null;
}

function Panel() {
  const sn = useSafetyNet();
  const { done } = useFirstWeekPlan();
  const { enabled: jobsEnabled } = useJobFinder();
  const months = sn.survivalMonths;
  const tone = runwayTone(months);

  return (
    <section
      aria-label="Emergency Mode"
      className="bg-white dark:bg-gray-900 rounded-2xl border-2 border-indigo-500 shadow-sm p-5 space-y-4"
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-extrabold tracking-wider text-indigo-600 dark:text-indigo-300">🛟 EMERGENCY MODE</p>
        <Link href="/safety-net" className="text-sm font-bold text-indigo-600 dark:text-indigo-300 hover:underline">Full plan ›</Link>
      </div>

      {sn.loading ? (
        <div className="h-16 rounded-xl bg-gray-100 dark:bg-white/5 animate-pulse" />
      ) : months == null ? (
        <Link href="/safety-net" className="block text-sm text-gray-500 dark:text-gray-400 hover:text-indigo-600">
          Set your emergency fund to see how long you could go without income ›
        </Link>
      ) : (
        <>
          <div className="flex items-center gap-4 flex-wrap">
            <p className={`text-4xl font-extrabold tracking-tight ${tone.text}`}>{formatMonths(months)}</p>
            <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-white">of runway on essentials</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">≈ {formatINR(sn.essentialMonthly)} / month to cover</p>
            </div>
          </div>
          <div className="h-2 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
            <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${tone.pct}%` }} />
          </div>
        </>
      )}

      <Link
        href="/safety-net"
        className="flex items-center justify-between rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/5 px-4 py-3 hover:border-indigo-300"
      >
        <span className="text-sm font-bold text-gray-900 dark:text-white">📋 First-week plan</span>
        <span className="text-sm font-bold text-indigo-600 dark:text-indigo-300">{done.length}/{FIRST_WEEK_TASK_COUNT} ›</span>
      </Link>
      {jobsEnabled && (
        <Link
          href="/jobs"
          className="flex items-center justify-between rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/5 px-4 py-3 hover:border-indigo-300"
        >
          <span className="text-sm font-bold text-gray-900 dark:text-white">💼 Keep applying</span>
          <span className="text-sm font-bold text-indigo-600 dark:text-indigo-300">›</span>
        </Link>
      )}
    </section>
  );
}
