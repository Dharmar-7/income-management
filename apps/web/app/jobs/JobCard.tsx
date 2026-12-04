'use client';

import Link from 'next/link';
import { cardCls } from '@/components/ui';
import { relativeTime, safeHref, stageLabel, type Job, type JobStage } from '@/lib/explore';

// One job result, the web twin of the phone's job card: source + age, NEW and
// stage pills, ☆ save, apply link, and Mark applied / Hide buttons.

const SOURCE_DOT: Record<string, string> = {
  Adzuna: 'bg-indigo-500',
  Remotive: 'bg-teal-500',
  RemoteOK: 'bg-violet-500',
  Arbeitnow: 'bg-orange-500',
};

export const STAGE_PILL: Record<JobStage, string> = {
  applied: 'bg-indigo-600',
  interviewing: 'bg-violet-600',
  offer: 'bg-emerald-600',
  rejected: 'bg-rose-600',
};

export function postedAgo(iso: string | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : relativeTime(t);
}

const badgeCls =
  'text-xs font-medium rounded-lg px-2 py-0.5 border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300';
const actionCls =
  'flex-1 rounded-xl py-1.5 text-xs font-semibold border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700';

export default function JobCard({ job, isNew, saved, hidden, stage, onToggleSave, onToggleTrack, onToggleHide }: {
  job: Job;
  isNew: boolean;
  saved: boolean;
  hidden: boolean;
  stage: JobStage | undefined;
  onToggleSave: () => void;
  onToggleTrack: () => void;
  onToggleHide: () => void;
}) {
  const href = safeHref(job.url);
  const when = postedAgo(job.postedAt);
  return (
    <article
      data-testid="job-card"
      className={`${cardCls} p-4 ${isNew ? '!border-indigo-500' : ''} ${hidden ? 'opacity-55' : ''}`}
    >
      <div className="flex items-center gap-2 mb-1.5 text-xs">
        <span className={`w-2 h-2 rounded-full ${SOURCE_DOT[job.source] ?? 'bg-gray-400'}`} aria-hidden />
        <span className="font-semibold text-gray-500 dark:text-gray-400">{job.source}</span>
        {when && <span className="text-gray-400 dark:text-gray-500">· {when}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {isNew && <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEW</span>}
          {stage && (
            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white ${STAGE_PILL[stage]}`}>
              ✓ {stageLabel(stage).toUpperCase()}
            </span>
          )}
          <button
            type="button"
            onClick={onToggleSave}
            aria-label={saved ? `Remove ${job.title} from saved` : `Save ${job.title}`}
            aria-pressed={saved}
            className={`text-lg leading-none ${saved ? 'text-amber-500' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
          >
            {saved ? '★' : '☆'}
          </button>
        </span>
      </div>

      <h3 className="font-semibold text-gray-900 dark:text-white leading-snug">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{job.title}</a>
        ) : job.title}
      </h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 truncate">
        {job.company}{job.location ? ` · ${job.location}` : ''}
      </p>
      {job.description && (
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 line-clamp-2">{job.description}</p>
      )}

      {(job.remote || job.salary || job.type) && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {job.remote && <span className={badgeCls}>🌍 Remote</span>}
          {job.salary && <span className={badgeCls}>💰 {job.salary}</span>}
          {job.type && <span className={badgeCls}>{job.type.replace(/_/g, ' ')}</span>}
        </div>
      )}

      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block mt-3 text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline"
        >
          Apply on {job.source} ↗
        </a>
      )}

      <div className="flex gap-2 mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
        <button
          type="button"
          onClick={onToggleTrack}
          className={`${actionCls} ${stage ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-600 dark:text-gray-300'}`}
        >
          {stage ? `✓ ${stageLabel(stage)}` : 'Mark applied'}
        </button>
        <button type="button" onClick={onToggleHide} className={`${actionCls} text-gray-600 dark:text-gray-300`}>
          {hidden ? 'Unhide' : '🙈 Hide'}
        </button>
        <Link href={atsHref(job)} className={`${actionCls} ml-auto text-indigo-600 dark:text-indigo-300`}>
          🎯 Check my fit
        </Link>
      </div>
    </article>
  );
}

// Opens ATS Check with this job's title and description filled in (the
// description is trimmed so the link stays a sensible length).
export function atsHref(job: Pick<Job, 'title' | 'description'>): string {
  const qs = new URLSearchParams({ title: job.title });
  if (job.description) qs.set('jd', job.description.slice(0, 1500));
  return `/ats?${qs.toString()}`;
}
