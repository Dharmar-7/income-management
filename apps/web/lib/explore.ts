'use client';

import { useLocalPref } from '@/lib/localPref';

// The website's job-hunt and reading stores: saved jobs and articles, the
// application tracker, Applied/Hidden marks, saved searches and the Job Finder
// switch. Kept in this browser (localStorage) with the SAME keys and shapes as
// the phone app (apps/mobile/lib/bookmarks.ts, jobTracker.ts, jobStatus.ts,
// jobSearches.ts, useJobFinder.ts). Like the phone, never sent to our database.

// ─── Shapes (match the phone) ────────────────────────────────────────────────

export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  salary: string | null;
  type: string | null;
  category: string | null;
  description: string | null;
  source: string;
  url: string;
  postedAt: string | null;
}
export interface JobsResponse { jobs: Job[]; count: number; sources: string[]; countries?: Record<string, number> }

export interface SavedJob {
  id: string; title: string; company: string; location: string; remote: boolean;
  salary: string | null; type: string | null; source: string; url: string;
  description: string | null; postedAt: string | null; savedAt: number;
}

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  category?: 'markets' | 'tech' | 'science';
  published: number | null;
}

export interface SavedArticle {
  id: string; title: string; summary: string; link: string; source: string;
  published: number | null; savedAt: number;
}

export type JobStage = 'applied' | 'interviewing' | 'offer' | 'rejected';
export const STAGES: { key: JobStage; label: string }[] = [
  { key: 'applied', label: 'Applied' },
  { key: 'interviewing', label: 'Interviewing' },
  { key: 'offer', label: 'Offer' },
  { key: 'rejected', label: 'Rejected' },
];
export const stageLabel = (s: JobStage) => STAGES.find(x => x.key === s)?.label ?? s;

export interface TrackedJob {
  id: string; title: string; company: string; location: string; url: string;
  source: string; salary: string | null; stage: JobStage; updatedAt: number;
}
export type TrackInput = Omit<TrackedJob, 'stage' | 'updatedAt'>;

export type JobStatus = 'applied' | 'hidden';

export interface SavedSearch {
  id: string; label: string; what: string; company?: string; where: string; level: string;
  type?: string; salaryMin?: number; seenJobIds: string[]; createdAt: number; lastRunAt?: number;
}

const CAP = 200;
const parseList = <T,>(raw: string): T[] => {
  const v = JSON.parse(raw);
  // Drop junk entries (null, strings…): every list item is read as `item.id`.
  return Array.isArray(v) ? (v.filter(x => x && typeof x === 'object' && typeof x.id === 'string') as T[]) : [];
};

// ─── Bookmarks ───────────────────────────────────────────────────────────────

function useBookmarks<T extends { id: string; savedAt: number }>(key: string) {
  const pref = useLocalPref<T[]>(key, [], { parse: parseList<T> });
  const ids = new Set(pref.value.map(i => i.id));
  return {
    items: pref.value,
    isSaved: (id: string) => ids.has(id),
    // Add if absent, remove if present. Returns true when it was just saved.
    toggle(item: Omit<T, 'savedAt'>): boolean {
      let saved = false;
      pref.update(list => {
        if (list.some(x => x.id === item.id)) return list.filter(x => x.id !== item.id);
        saved = true;
        return [{ ...item, savedAt: Date.now() } as T, ...list].slice(0, CAP);
      });
      return saved;
    },
    remove: (id: string) => pref.update(list => list.filter(x => x.id !== id)),
    restore: (item: T) => pref.update(list => (list.some(x => x.id === item.id) ? list : [item, ...list].slice(0, CAP))),
  };
}

export const useSavedJobs = () => useBookmarks<SavedJob>('velora-saved-jobs');
export const useSavedArticles = () => useBookmarks<SavedArticle>('velora-saved-articles');

export function toSavedJob(j: Job): Omit<SavedJob, 'savedAt'> {
  return {
    id: j.id, title: j.title, company: j.company, location: j.location, remote: j.remote,
    salary: j.salary, type: j.type, source: j.source, url: j.url, description: j.description, postedAt: j.postedAt,
  };
}

export function toSavedArticle(a: NewsItem): Omit<SavedArticle, 'savedAt'> {
  return { id: a.id, title: a.title, summary: a.summary, link: a.link, source: a.source, published: a.published };
}

// ─── Application tracker ─────────────────────────────────────────────────────

export function useJobTracker() {
  const pref = useLocalPref<TrackedJob[]>('velora-job-tracker', [], { parse: parseList<TrackedJob> });
  const byId = new Map(pref.value.map(j => [j.id, j.stage] as const));
  return {
    items: pref.value,
    stageOf: (id: string) => byId.get(id),
    track: (job: TrackInput) =>
      pref.update(list =>
        list.some(x => x.id === job.id) ? list : [{ ...job, stage: 'applied' as const, updatedAt: Date.now() }, ...list].slice(0, CAP)),
    setStage: (id: string, stage: JobStage) =>
      pref.update(list => list.map(x => (x.id === id ? { ...x, stage, updatedAt: Date.now() } : x))),
    remove: (id: string) => pref.update(list => list.filter(x => x.id !== id)),
    restore: (entry: TrackedJob) =>
      pref.update(list => (list.some(x => x.id === entry.id) ? list : [entry, ...list].slice(0, CAP))),
  };
}

// ─── Applied / Hidden marks ──────────────────────────────────────────────────

export function useJobStatus() {
  const pref = useLocalPref<Record<string, JobStatus>>('velora-job-status', {}, {
    parse: raw => {
      const v = JSON.parse(raw);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    },
  });
  const map = pref.value;
  return {
    map,
    statusOf: (id: string) => map[id],
    // Set a status, or clear it when the same one is chosen again.
    setStatus: (id: string, status: JobStatus) =>
      pref.update(cur => {
        const next = { ...cur };
        if (next[id] === status) delete next[id];
        else next[id] = status;
        return next;
      }),
    clear: (id: string) =>
      pref.update(cur => {
        const next = { ...cur };
        delete next[id];
        return next;
      }),
    hiddenCount: Object.values(map).filter(s => s === 'hidden').length,
  };
}

// ─── Saved searches (this browser only; alerts come from the phone's list) ──

export function signatureOf(p: { what: string; company?: string; where: string; level: string; type?: string; salaryMin?: number }): string {
  return [p.what.trim().toLowerCase(), (p.company ?? '').trim().toLowerCase(), p.where, p.level, p.type ?? '', p.salaryMin ?? ''].join('|');
}

export function useJobSearches() {
  const pref = useLocalPref<SavedSearch[]>('velora-job-searches', [], { parse: parseList<SavedSearch> });
  return {
    searches: pref.value,
    add: (s: SavedSearch) =>
      pref.update(list => {
        const existing = list.find(x => x.id === s.id);
        const merged = existing ? { ...existing, ...s, seenJobIds: s.seenJobIds.length ? s.seenJobIds : existing.seenJobIds } : s;
        return [merged, ...list.filter(x => x.id !== s.id)].slice(0, 12);
      }),
    remove: (id: string) => pref.update(list => list.filter(x => x.id !== id)),
    markSeen: (id: string, jobIds: string[]) =>
      pref.update(list => list.map(x => (x.id === id ? { ...x, seenJobIds: jobIds, lastRunAt: Date.now() } : x))),
  };
}

// ─── Job Finder switch (opt-in, like the phone) ──────────────────────────────

export function useJobFinder() {
  const pref = useLocalPref<boolean>('velora-job-finder-enabled', false, {
    parse: raw => raw === '1',
    serialize: v => (v ? '1' : '0'),
  });
  return { enabled: pref.value, setEnabled: pref.set, loading: pref.loading };
}

// ─── Small display helpers ───────────────────────────────────────────────────

export function relativeTime(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return '';
  const mins = Math.round((now - ms) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// Only http(s) links become hrefs (feeds and job boards are outside data).
export const safeHref = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined);
