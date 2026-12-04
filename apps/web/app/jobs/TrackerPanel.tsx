'use client';

import { cardCls } from '@/components/ui';
import { useToast } from '@/context/ToastContext';
import { safeHref, STAGES, useJobTracker, type TrackedJob } from '@/lib/explore';
import { STAGE_PILL } from './JobCard';

// "My applications": every job you marked applied, with its stage
// (Applied → Interviewing → Offer / Rejected). Same list as the phone's
// Saved → Applied tab, kept in this browser.

export default function TrackerPanel() {
  const tracker = useJobTracker();
  const toast = useToast();

  function remove(item: TrackedJob) {
    tracker.remove(item.id);
    toast.show('Removed from Applied', { actionLabel: 'Undo', onAction: () => tracker.restore(item) });
  }

  if (tracker.items.length === 0) {
    return (
      <p className="text-sm text-gray-500 dark:text-gray-400">
        No applications tracked yet. Click “Mark applied” on a job to start.
      </p>
    );
  }

  return (
    <ul className="space-y-3" aria-label="My applications">
      {tracker.items.map(item => {
        const href = safeHref(item.url);
        return (
          <li key={item.id} className={`${cardCls} p-4`}>
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">{item.source}</p>
                <p className="font-semibold text-gray-900 dark:text-white leading-snug">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{item.title}</a>
                  ) : item.title}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400 truncate">
                  {item.company}{item.location ? ` · ${item.location}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove(item)}
                aria-label={`Stop tracking ${item.title}`}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
              >
                ✕
              </button>
            </div>
            <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label={`Stage for ${item.title}`}>
              {STAGES.map(s => {
                const on = item.stage === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => tracker.setStage(item.id, s.key)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                      on
                        ? `${STAGE_PILL[s.key]} border-transparent text-white`
                        : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
