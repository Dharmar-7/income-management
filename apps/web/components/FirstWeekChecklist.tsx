'use client';

import Link from 'next/link';
import { useFirstWeekPlan } from '@/lib/safetyNet';
import { cardCls } from '@/components/ui';

interface Task { id: string; icon: string; title: string; subtitle: string; href?: string }

// The first moves that actually matter if the income stops — ordered by
// urgency. India-aware: PF/EPF is a genuine backup, and group health cover
// ends with the job. Same tasks (and ids) as the phone, including the "Open ›"
// links to ATS Check and Jobs.
const TASKS: Task[] = [
  { id: 'runway', icon: '🛟', title: 'Know your runway', subtitle: 'Set your emergency fund above so you know how many months you’ve got.' },
  { id: 'cutspend', icon: '✂️', title: 'Cut optional spending', subtitle: 'Pause subscriptions and non-essentials — every cut buys you more time.' },
  { id: 'sip', icon: '📈', title: 'Pause SIPs & auto-invests', subtitle: 'Free up monthly cash now; you can restart the moment you’re back on your feet.' },
  { id: 'pf', icon: '🏦', title: 'Check your PF / EPF', subtitle: 'When unemployed you can withdraw part of it — treat it as a backup fund.' },
  { id: 'health', icon: '🩺', title: 'Sort personal health cover', subtitle: 'Group cover from your job ends — don’t leave yourself uninsured.' },
  { id: 'resume', icon: '📄', title: 'Refresh resume & check ATS', subtitle: 'Score it against a real job before you apply.', href: '/ats' },
  { id: 'apply', icon: '💼', title: 'Start applying', subtitle: 'Line up roles and set alerts for new matches.', href: '/jobs' },
];

// Total number of first-week tasks — shown in the Emergency Mode panel's
// progress readout so it stays in sync with this list.
export const FIRST_WEEK_TASK_COUNT = TASKS.length;

// A checkable action plan for a job loss — lives on the Safety Net page and is
// summarised in the Emergency Mode panel. Progress is stored in this browser.
export default function FirstWeekChecklist() {
  const { done, toggleTask } = useFirstWeekPlan();

  const doneSet = new Set(done);
  const doneCount = TASKS.filter(t => doneSet.has(t.id)).length;
  const pct = (doneCount / TASKS.length) * 100;

  return (
    <section className={`${cardCls} p-5 space-y-3`}>
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-gray-900 dark:text-white">📋 Your first-week plan</h2>
        <p className="font-extrabold text-emerald-600 dark:text-emerald-400" data-testid="first-week-count">
          {doneCount}<span className="text-sm font-bold text-gray-400"> / {TASKS.length}</span>
        </p>
      </div>
      <div className="h-1.5 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
      </div>

      <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
        {TASKS.map(task => {
          const isDone = doneSet.has(task.id);
          return (
            <li key={task.id} className="flex items-start gap-2">
              <label className="flex-1 min-w-0 flex items-start gap-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={isDone}
                  onChange={() => toggleTask(task.id)}
                  aria-label={`${isDone ? 'Mark not done' : 'Mark done'}: ${task.title}`}
                />
                <span
                  aria-hidden
                  className={`mt-0.5 w-6 h-6 shrink-0 rounded-full border-2 flex items-center justify-center text-xs font-black text-white peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 ${
                    isDone ? 'bg-emerald-500 border-emerald-500' : 'border-gray-300 dark:border-gray-600'
                  }`}
                >
                  {isDone && '✓'}
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`flex items-center gap-2 text-sm font-semibold ${isDone ? 'text-gray-400 line-through' : 'text-gray-900 dark:text-white'}`}>
                    <span>{task.icon}</span><span className="truncate">{task.title}</span>
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 leading-relaxed mt-0.5">{task.subtitle}</span>
                </span>
              </label>
              {task.href && (
                <Link href={task.href} className="shrink-0 py-2 text-xs font-bold text-indigo-600 dark:text-indigo-300 hover:underline">
                  Open ›
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
