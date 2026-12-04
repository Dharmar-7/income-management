'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/context/ToastContext';
import { cardCls, primaryBtn } from '@/components/ui';
import {
  STAGES, relativeTime, safeHref, useJobTracker, useSavedArticles, useSavedJobs,
  type JobStage, type SavedArticle, type SavedJob, type TrackedJob,
} from '@/lib/explore';
import { readerHref, shareLink } from '../news/NewsView';

// 🔖 Saved — web twin of the phone's Saved screen: saved jobs, the job
// application tracker and saved articles. Kept in this browser only.

export type SavedTab = 'jobs' | 'applied' | 'articles';

const STAGE_ON: Record<JobStage, string> = {
  applied: 'bg-indigo-600 border-indigo-600 text-white',
  interviewing: 'bg-violet-600 border-violet-600 text-white',
  offer: 'bg-emerald-600 border-emerald-600 text-white',
  rejected: 'bg-rose-600 border-rose-600 text-white',
};

const iconBtn = 'text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-200';

export default function SavedView({ initialTab = 'jobs' }: { initialTab?: SavedTab }) {
  const [tab, setTab] = useState<SavedTab>(initialTab);
  const toast = useToast();
  const savedJobs = useSavedJobs();
  const savedArticles = useSavedArticles();
  const tracker = useJobTracker();

  function removeJob(item: SavedJob) {
    savedJobs.remove(item.id);
    toast.show('Removed from saved', { actionLabel: 'Undo', onAction: () => savedJobs.restore(item) });
  }
  function removeArticle(item: SavedArticle) {
    savedArticles.remove(item.id);
    toast.show('Removed from saved', { actionLabel: 'Undo', onAction: () => savedArticles.restore(item) });
  }
  function removeTracked(item: TrackedJob) {
    tracker.remove(item.id);
    toast.show('Removed from Applied', { actionLabel: 'Undo', onAction: () => tracker.restore(item) });
  }

  const counts: Record<SavedTab, number> = {
    jobs: savedJobs.items.length,
    applied: tracker.items.length,
    articles: savedArticles.items.length,
  };
  const tabs: { key: SavedTab; label: string }[] = [
    { key: 'jobs', label: `💼 Jobs (${counts.jobs})` },
    { key: 'applied', label: `📋 Applied (${counts.applied})` },
    { key: 'articles', label: `📰 Articles (${counts.articles})` },
  ];
  const empty: Record<SavedTab, { emoji: string; text: string; href: string; cta: string }> = {
    jobs: { emoji: '🔖', text: 'No saved jobs yet. Click the ☆ on any job to keep it here.', href: '/jobs', cta: '🔎 Find jobs' },
    applied: { emoji: '📋', text: 'No applications tracked yet. Click “Mark applied” on a job to start.', href: '/jobs', cta: '🔎 Find jobs' },
    articles: { emoji: '🔖', text: 'No saved articles yet. Click the ☆ on any story to keep it here.', href: '/news', cta: '📰 Browse news' },
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">🔖 Saved</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          Jobs and stories you kept, and the jobs you applied to. Saved in this browser only.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Saved sections"
        className="flex flex-wrap gap-1.5 rounded-2xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-gray-800/60 p-1.5 w-full sm:w-fit"
      >
        {tabs.map(t => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
              tab === t.key
                ? 'bg-white dark:bg-gray-900 text-indigo-700 dark:text-indigo-200 shadow-sm'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {counts[tab] === 0 ? (
        <div className={`${cardCls} p-10 text-center space-y-3`}>
          <div className="text-4xl">{empty[tab].emoji}</div>
          <p className="text-sm text-gray-500 dark:text-gray-400">{empty[tab].text}</p>
          <Link href={empty[tab].href} className={`inline-block ${primaryBtn}`}>{empty[tab].cta}</Link>
        </div>
      ) : tab === 'jobs' ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {savedJobs.items.map(item => {
            const href = safeHref(item.url);
            return (
              <li key={item.id} className={`${cardCls} p-4 flex flex-col`}>
                <div className="flex items-center gap-3 mb-1">
                  <span className="flex-1 text-xs font-semibold text-gray-500 dark:text-gray-400 truncate">{item.source}</span>
                  {href && <button onClick={() => shareLink(item.title, href, toast)} className={iconBtn}>Share</button>}
                  <button onClick={() => removeJob(item)} aria-label={`Remove ${item.title}`} className="text-lg leading-none text-amber-500">★</button>
                </div>
                <h2 className="font-bold text-gray-900 dark:text-white leading-snug">{item.title}</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                  {item.company}{item.location ? ` · ${item.location}` : ''}
                </p>
                <div className="flex items-end justify-between gap-2 mt-3 flex-1">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">
                      Apply on {item.source} ↗
                    </a>
                  ) : <span />}
                  {item.salary && <span className="text-xs text-gray-500 dark:text-gray-400">💰 {item.salary}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : tab === 'applied' ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {tracker.items.map(item => {
            const href = safeHref(item.url);
            return (
              <li key={item.id} className={`${cardCls} p-4`}>
                <div className="flex items-center gap-3 mb-1">
                  <span className="flex-1 text-xs font-semibold text-gray-500 dark:text-gray-400 truncate">
                    {item.source}{item.updatedAt ? ` · updated ${relativeTime(item.updatedAt)}` : ''}
                  </span>
                  <button onClick={() => removeTracked(item)} aria-label={`Remove ${item.title}`} className={iconBtn}>✕</button>
                </div>
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="font-bold text-gray-900 dark:text-white leading-snug hover:text-indigo-600 dark:hover:text-indigo-300">
                    {item.title} ↗
                  </a>
                ) : (
                  <h2 className="font-bold text-gray-900 dark:text-white leading-snug">{item.title}</h2>
                )}
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                  {item.company}{item.location ? ` · ${item.location}` : ''}
                </p>
                <div className="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="Application stage">
                  {STAGES.map(s => {
                    const on = item.stage === s.key;
                    return (
                      <button
                        key={s.key}
                        aria-pressed={on}
                        onClick={() => tracker.setStage(item.id, s.key)}
                        className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                          on ? STAGE_ON[s.key] : 'border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700'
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
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {savedArticles.items.map(item => {
            const href = safeHref(item.link);
            const when = relativeTime(item.published);
            return (
              <li key={item.id} className={`${cardCls} p-4 flex flex-col`}>
                <div className="flex items-center gap-3 mb-1">
                  <span className="flex-1 text-xs font-semibold text-gray-500 dark:text-gray-400 truncate">
                    {item.source}{when ? ` · ${when}` : ''}
                  </span>
                  {href && <button onClick={() => shareLink(item.title, href, toast)} className={iconBtn}>Share</button>}
                  <button onClick={() => removeArticle(item)} aria-label={`Remove ${item.title}`} className="text-lg leading-none text-amber-500">★</button>
                </div>
                {href ? (
                  <Link
                    href={readerHref({ url: href, title: item.title, source: item.source, summary: item.summary, from: 'saved' })}
                    className="group flex-1"
                  >
                    <h2 className="font-bold text-gray-900 dark:text-white leading-snug group-hover:text-indigo-600 dark:group-hover:text-indigo-300">{item.title}</h2>
                    {item.summary && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 line-clamp-2">{item.summary}</p>}
                  </Link>
                ) : (
                  <div className="flex-1">
                    <h2 className="font-bold text-gray-900 dark:text-white leading-snug">{item.title}</h2>
                    {item.summary && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 line-clamp-2">{item.summary}</p>}
                  </div>
                )}
                {href && (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="mt-3 text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">
                    Open original ↗
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
