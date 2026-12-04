'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useBrainData } from '@/lib/brainData';
import { cardCls, ghostBtn } from '@/components/ui';
import AskPanel, { type AskTurn } from './AskPanel';
import InsightsPanel from './InsightsPanel';
import PlannersPanel from './PlannersPanel';
import TaxPanel from './TaxPanel';

// 🧠 Velora Brain — a private, rules-and-maths money expert (web twin of the
// phone's Brain tab). Everything is worked out in the browser from the user's
// own data; no AI model, no extra cost.

export type BrainTab = 'ask' | 'insights' | 'planners' | 'tax';
const TABS: { key: BrainTab; label: string }[] = [
  { key: 'ask', label: '💬 Ask' },
  { key: 'insights', label: '💡 Insights' },
  { key: 'planners', label: '🧮 Planners' },
  { key: 'tax', label: '🧾 Tax' },
];

export default function BrainView({ initialTab = 'ask' }: { initialTab?: BrainTab }) {
  const [tab, setTab] = useState<BrainTab>(initialTab);
  const [thread, setThread] = useState<AskTurn[]>([]); // kept here so switching tabs doesn't lose it
  const data = useBrainData();

  // Ask answers can point at another tab, e.g. "Open the planner".
  function openTab(t: BrainTab) {
    setTab(t);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">🧠 Velora Brain</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Your private money expert. Works it out in your browser from your own data, for free.
          </p>
        </div>
        <button onClick={data.refetch} disabled={data.refreshing} className={ghostBtn}>
          {data.refreshing ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Velora Brain sections"
        className="flex flex-wrap gap-1.5 rounded-2xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-gray-800/60 p-1.5 w-full sm:w-fit"
      >
        {TABS.map(t => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
              tab === t.key
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:bg-white dark:hover:bg-gray-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {data.loading ? (
        <div className="space-y-3" aria-label="Loading">
          {[0, 1, 2].map(i => <div key={i} className={`${cardCls} h-24 animate-pulse`} />)}
        </div>
      ) : data.error ? (
        <div className={`${cardCls} p-6 text-center text-sm text-gray-500 dark:text-gray-400`}>
          Couldn&apos;t load your history. Press Refresh to try again.
        </div>
      ) : (
        <>
          {tab === 'ask' && <AskPanel data={data} thread={thread} setThread={setThread} onOpenTab={openTab} />}
          {tab === 'insights' && <InsightsPanel data={data} />}
          {tab === 'planners' && <PlannersPanel data={data} />}
          {tab === 'tax' && <TaxPanel data={data} />}
        </>
      )}

      <Link
        href="/coach"
        className={`${cardCls} flex items-center gap-3 p-4 hover:border-indigo-300 dark:hover:border-indigo-500/40 transition-colors`}
      >
        <span className="text-2xl">🧭</span>
        <span className="flex-1">
          <span className="block text-[15px] font-bold text-gray-900 dark:text-white">Investment Coach</span>
          <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">Readiness, your investment mix, goals and the money calendar</span>
        </span>
        <span className="text-2xl text-gray-300 dark:text-gray-600">›</span>
      </Link>
    </div>
  );
}
