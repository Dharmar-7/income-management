'use client';

import { useEffect, useState } from 'react';
import { cardCls, PageHeader } from '@/components/ui';
import { WEB_CHANGELOG, WEB_GUIDE, markGuideSeen, readGuideSeen } from '@/lib/webGuide';

export default function GuideView() {
  // What the viewer had seen before this visit, so new entries get a badge.
  const [seenBefore, setSeenBefore] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // Read once on mount (localStorage isn't available during server render).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeenBefore(readGuideSeen());
    markGuideSeen();
  }, []);
  const isNew = (date: string) => seenBefore != null && date > seenBefore;

  return (
    <>
      <PageHeader title="Guide" subtitle="What’s new on the website, and what everything does." />

      <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3">What’s new</h2>
      <div className="space-y-3 mb-10">
        {WEB_CHANGELOG.map(r => (
          <div key={r.date + r.title} className={`${cardCls} p-5`}>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-gray-900 dark:text-white">{r.title}</h3>
              {isNew(r.date) && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">NEW</span>}
              <span className="text-xs text-gray-400 ml-auto">
                {new Date(r.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
            </div>
            <ul className="mt-2 space-y-1 list-disc pl-5 text-sm text-gray-600 dark:text-gray-300">
              {r.points.map(p => <li key={p}>{p}</li>)}
            </ul>
          </div>
        ))}
      </div>

      <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3">What everything does</h2>
      <div className="space-y-8">
        {WEB_GUIDE.map(s => (
          <section key={s.title}>
            <h3 className="text-xs font-bold tracking-wider uppercase text-gray-400 mb-2">{s.title}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {s.items.map(i => (
                <div key={i.title} className={`${cardCls} p-4 flex gap-3`}>
                  <span className="text-2xl">{i.icon}</span>
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">{i.title}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{i.what}</p>
                    {i.where && <p className="text-xs text-indigo-600 dark:text-indigo-300 mt-1">↳ {i.where}</p>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
