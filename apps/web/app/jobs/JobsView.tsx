'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { DEFAULT_WHERE, emptyCountries, migrateSavedWhere, summarizeWhere } from '@income/core/countries';
import { apiFetch } from '@/lib/api';
import { useLocalPref } from '@/lib/localPref';
import { useToast } from '@/context/ToastContext';
import { cardCls, Chips, ghostBtn, inputCls, labelCls, PageHeader, primaryBtn } from '@/components/ui';
import {
  signatureOf, toSavedJob, useJobSearches, useJobStatus, useJobTracker, useSavedJobs,
  type Job, type JobsResponse, type SavedSearch,
} from '@/lib/explore';
import CountryPicker from './CountryPicker';
import JobCard from './JobCard';
import TrackerPanel from './TrackerPanel';

// Web version of the phone's Jobs screen (apps/mobile/app/(tabs)/jobs.tsx):
// search worldwide listings by role, company, location and more; save jobs,
// mark them applied or hide them; keep saved searches with "new since last
// visit" markers. Everything except the search itself stays in this browser.

const LEVELS = [
  { value: 'any', label: 'Any' },
  { value: 'junior', label: 'Junior' },
  { value: 'mid', label: 'Mid' },
  { value: 'senior', label: 'Senior' },
] as const;
type LevelKey = (typeof LEVELS)[number]['value'];

const TYPES = [
  { value: 'any', label: 'Any type' },
  { value: 'full_time', label: 'Full-time' },
  { value: 'part_time', label: 'Part-time' },
  { value: 'contract', label: 'Contract' },
  { value: 'freelance', label: 'Freelance' },
  { value: 'temporary', label: 'Temporary' },
  { value: 'internship', label: 'Internship' },
] as const;
type TypeKey = (typeof TYPES)[number]['value'];

const POSTED = [
  { value: 'any', label: 'Any time' },
  { value: '1', label: 'Past 24 hours' },
  { value: '3', label: 'Past 3 days' },
  { value: '7', label: 'Past week' },
] as const;
type PostedKey = (typeof POSTED)[number]['value'];

const SORTS = [
  { value: 'newest', label: '🕒 Newest' },
  { value: 'relevant', label: '🎯 Relevant' },
] as const;
type SortKey = (typeof SORTS)[number]['value'];

const MAX_PAGES = 5; // load-more ceiling (Adzuna pages), same as the phone

const levelLabel = (k: string) => LEVELS.find(l => l.value === k)?.label ?? k;
const typeLabel = (k: string) => TYPES.find(t => t.value === k)?.label ?? k;

// Common roles suggested as you type (same list as the phone). Free text still works.
const ROLE_SUGGESTIONS = [
  'Software Engineer', 'Frontend Developer', 'Backend Developer', 'Full Stack Developer',
  'React Developer', 'React Native Developer', 'Node.js Developer', 'Java Developer',
  'Python Developer', '.NET Developer', 'Android Developer', 'iOS Developer',
  'Mobile Developer', 'DevOps Engineer', 'Site Reliability Engineer', 'Cloud Engineer',
  'Data Engineer', 'Data Scientist', 'Data Analyst', 'Machine Learning Engineer',
  'AI Engineer', 'QA Engineer', 'Automation Test Engineer', 'Software Architect',
  'Engineering Manager', 'Product Manager', 'Project Manager', 'Program Manager',
  'Business Analyst', 'UI/UX Designer', 'Product Designer', 'Graphic Designer',
  'Cybersecurity Analyst', 'Security Engineer', 'Database Administrator', 'Systems Administrator',
  'Network Engineer', 'Technical Writer', 'Scrum Master', 'Solutions Architect',
  'Accountant', 'Financial Analyst', 'Investment Analyst', 'Auditor',
  'Sales Executive', 'Business Development Manager', 'Marketing Manager', 'Digital Marketing Specialist',
  'Content Writer', 'Customer Support', 'HR Manager', 'Recruiter', 'Operations Manager',
];

export function suggestRoles(input: string): string[] {
  const q = input.trim().toLowerCase();
  if (q.length < 1) return [];
  const starts = ROLE_SUGGESTIONS.filter(r => r.toLowerCase().startsWith(q));
  const contains = ROLE_SUGGESTIONS.filter(r => !r.toLowerCase().startsWith(q) && r.toLowerCase().includes(q));
  return [...starts, ...contains].filter(r => r.toLowerCase() !== q).slice(0, 6);
}

interface SearchParams { what: string; company?: string; where: string; level: LevelKey; type: TypeKey; salaryMin?: number }

function buildLabel(p: SearchParams): string {
  const company = p.company?.trim();
  const parts = [p.what.trim() || (company ? `@ ${company}` : 'Any role')];
  if (company && p.what.trim()) parts.push(`@ ${company}`);
  parts.push(summarizeWhere(p.where));
  if (p.level !== 'any') parts.push(levelLabel(p.level));
  if (p.type !== 'any') parts.push(typeLabel(p.type));
  if (p.salaryMin) parts.push(`≥${p.salaryMin}`);
  return parts.join(' · ');
}

// The query string the phone sends to GET /jobs.
export function buildJobsQuery(p: SearchParams, page = 1): string {
  const qs = new URLSearchParams();
  if (p.what) qs.set('what', p.what);
  if (p.company) qs.set('company', p.company);
  if (p.where === 'remote') qs.set('remote', 'true');
  else qs.set('country', p.where);
  if (p.level !== 'any') qs.set('level', p.level);
  if (p.type !== 'any') qs.set('type', p.type);
  if (p.salaryMin) qs.set('salaryMin', String(p.salaryMin));
  qs.set('sortByDate', 'true');
  if (page > 1) qs.set('page', String(page));
  return `/jobs?${qs.toString()}`;
}

// Remembered filters (same key and shape as the phone). Role and company are
// per-hunt, so they're not remembered.
// `v: 2` marks filters saved since All became the default (see migrateSavedWhere).
interface Filters { v?: 2; where: string; level: LevelKey; type: TypeKey; salary: string; postedWithin: PostedKey; sort: SortKey }
const DEFAULT_FILTERS: Filters = { v: 2, where: DEFAULT_WHERE, level: 'any', type: 'any', salary: '', postedWithin: 'any', sort: 'newest' };

const oneOf = <T extends string>(list: readonly { value: T }[], v: unknown, fallback: T): T =>
  list.find(x => x.value === v)?.value ?? fallback;

function parseFilters(raw: string): Filters {
  const f = JSON.parse(raw) as Partial<Record<keyof Filters, unknown>>;
  return {
    v: 2,
    where: migrateSavedWhere(f.where, f.v) ?? DEFAULT_FILTERS.where,
    level: oneOf(LEVELS, f.level, 'any'),
    type: oneOf(TYPES, f.type, 'any'),
    salary: typeof f.salary === 'string' ? f.salary : '',
    postedWithin: oneOf(POSTED, f.postedWithin, 'any'),
    sort: oneOf(SORTS, f.sort, 'newest'),
  };
}

// A search being shown. `prevSeen` is the snapshot of already-seen job ids taken
// when the search ran, so the NEW markers stay put after we save the new "seen" set.
interface Run { params: SearchParams; tracked: boolean; prevSeen: Set<string> }

export default function JobsView({ initialQuery }: { initialQuery?: string }) {
  const { getToken } = useAuth();
  const toast = useToast();
  const { searches, add, remove, markSeen } = useJobSearches();
  const savedJobs = useSavedJobs();
  const { statusOf, setStatus, map: statusMap } = useJobStatus();
  const tracker = useJobTracker();
  const filtersPref = useLocalPref<Filters>('velora-jobs-filters', DEFAULT_FILTERS, { parse: parseFilters });
  const { where, level, type, salary, postedWithin, sort } = filtersPref.value;
  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    filtersPref.update(f => ({ ...f, [key]: value }));

  const [role, setRole] = useState('');
  const [showRoleSug, setShowRoleSug] = useState(false);
  const [company, setCompany] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [showTracker, setShowTracker] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const markedRef = useRef<string | null>(null); // saves "seen" once per run

  const submitted = run?.params ?? null;
  const roleSuggestions = useMemo(() => suggestRoles(role), [role]);
  const activeFilterCount =
    (where !== DEFAULT_WHERE ? 1 : 0) + (level !== 'any' ? 1 : 0) + (type !== 'any' ? 1 : 0) +
    (postedWithin !== 'any' ? 1 : 0) + (salary.trim() ? 1 : 0);

  function makeRun(params: SearchParams): Run {
    const saved = searches.find(s => s.id === signatureOf(params)) ?? null;
    return { params, tracked: !!saved, prevSeen: new Set(saved?.seenJobIds ?? []) };
  }

  function runWith(params: SearchParams) {
    markedRef.current = null;
    setRun(makeRun(params));
  }

  // Deep link: /jobs?q=Google searches that term across all major markets
  // (like a watchlist tap on the phone). Handled once per distinct term.
  const [handledQ, setHandledQ] = useState<string | undefined>(undefined);
  if (initialQuery && initialQuery !== handledQ) {
    setHandledQ(initialQuery);
    setRole(initialQuery);
    setRun(makeRun({ what: initialQuery, where: 'all', level: 'any', type: 'any' }));
  }

  const query = useInfiniteQuery({
    queryKey: ['jobs', submitted],
    enabled: !!submitted,
    staleTime: 5 * 60_000,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const token = await getToken();
      return apiFetch<JobsResponse>(buildJobsQuery(submitted!, pageParam), token!);
    },
    getNextPageParam: (lastPage, allPages) => {
      // Remote boards aren't paginated, so "Load more" is for country searches only.
      if (submitted?.where === 'remote') return undefined;
      if (allPages.length >= MAX_PAGES) return undefined;
      return lastPage.jobs.length > 0 ? allPages.length + 1 : undefined;
    },
  });

  // Picked countries the first page found nothing for (e.g. Japan).
  const noJobsIn = useMemo(
    () => (submitted ? emptyCountries(query.data?.pages[0]?.countries, submitted.where) : []),
    [query.data, submitted],
  );

  // All loaded pages, flattened and de-duped by id.
  const rawJobs = useMemo(() => {
    const all = query.data?.pages.flatMap(p => p.jobs) ?? [];
    const seen = new Set<string>();
    return all.filter(j => (seen.has(j.id) ? false : (seen.add(j.id), true)));
  }, [query.data]);

  const submittedSig = submitted ? signatureOf(submitted) : null;
  const isSearchSaved = !!submittedSig && searches.some(s => s.id === submittedSig);
  const tracked = !!run?.tracked && isSearchSaved;
  const isNew = (job: Job) => tracked && !run!.prevSeen.has(job.id);

  // Relevance = how well the title/company match the searched words.
  const relScore = useMemo(() => {
    const terms = `${submitted?.what ?? ''} ${submitted?.company ?? ''}`
      .toLowerCase().split(/\s+/).filter(t => t.length >= 2);
    return (j: Job) => {
      if (!terms.length) return 0;
      const title = j.title.toLowerCase();
      const co = j.company.toLowerCase();
      return terms.reduce((n, t) => n + (title.includes(t) ? 2 : 0) + (co.includes(t) ? 1 : 0), 0);
    };
  }, [submitted]);

  const hiddenInResults = rawJobs.filter(j => statusMap[j.id] === 'hidden').length;

  const visibleJobs = useMemo(() => {
    let list = showHidden ? rawJobs : rawJobs.filter(j => statusMap[j.id] !== 'hidden');
    if (postedWithin !== 'any') {
      const cutoff = Date.now() - Number(postedWithin) * 86_400_000;
      list = list.filter(j => {
        const t = j.postedAt ? Date.parse(j.postedAt) : NaN;
        return !Number.isNaN(t) && t >= cutoff;
      });
    }
    if (sort === 'relevant') list = [...list].sort((a, b) => relScore(b) - relScore(a));
    return list;
  }, [rawJobs, statusMap, showHidden, postedWithin, sort, relScore]);

  const newCount = tracked ? visibleJobs.filter(isNew).length : 0;

  // Save this run's results as "seen" once, so the next visit only flags new postings.
  useEffect(() => {
    if (!run || !rawJobs.length || !run.tracked) return;
    const sig = signatureOf(run.params);
    if (markedRef.current === sig) return;
    markedRef.current = sig;
    markSeen(sig, rawJobs.map(j => j.id));
  }, [rawJobs, run]); // eslint-disable-line react-hooks/exhaustive-deps

  function currentParams(what = role.trim()): SearchParams {
    const digits = salary.replace(/[^0-9]/g, '');
    return { what, company: company.trim() || undefined, where, level, type, salaryMin: digits ? Number(digits) : undefined };
  }

  function runSearch() {
    setShowRoleSug(false);
    runWith(currentParams());
  }

  function pickRole(r: string) {
    setRole(r);
    setShowRoleSug(false);
    runWith(currentParams(r));
  }

  function loadSaved(s: SavedSearch) {
    const lv = oneOf(LEVELS, s.level, 'any');
    const ty = oneOf(TYPES, s.type, 'any');
    setRole(s.what);
    setShowRoleSug(false);
    setCompany(s.company ?? '');
    filtersPref.update(f => ({ ...f, where: s.where, level: lv, type: ty, salary: s.salaryMin ? String(s.salaryMin) : '' }));
    runWith({ what: s.what, company: s.company, where: s.where, level: lv, type: ty, salaryMin: s.salaryMin });
  }

  function resetFilters() {
    filtersPref.update(f => ({ ...f, where: DEFAULT_WHERE, level: 'any', type: 'any', salary: '', postedWithin: 'any' }));
  }

  function toggleSaveSearch() {
    if (!run || !submittedSig) return;
    if (isSearchSaved) {
      remove(submittedSig);
      setRun({ ...run, tracked: false });
      toast.show('Search removed');
      return;
    }
    // Start tracking from now: what's on screen doesn't count as new next time.
    const ids = rawJobs.map(j => j.id);
    add({
      id: submittedSig,
      label: buildLabel(run.params),
      what: run.params.what, company: run.params.company, where: run.params.where,
      level: run.params.level, type: run.params.type, salaryMin: run.params.salaryMin,
      seenJobIds: ids,
      createdAt: Date.now(),
      lastRunAt: Date.now(),
    });
    markedRef.current = submittedSig;
    setRun({ ...run, tracked: true, prevSeen: new Set(ids) });
    toast.show('Search saved in this browser. New jobs will be marked NEW next time.', { type: 'success' });
  }

  function toggleSaveJob(job: Job) {
    const nowSaved = savedJobs.toggle(toSavedJob(job));
    toast.show(nowSaved ? 'Saved ✓' : 'Removed from saved', nowSaved ? { type: 'success' } : {});
  }

  function toggleHide(job: Job) {
    const wasHidden = statusOf(job.id) === 'hidden';
    setStatus(job.id, 'hidden'); // toggles
    if (!wasHidden) toast.show('Job hidden', { actionLabel: 'Undo', onAction: () => setStatus(job.id, 'hidden') });
  }

  function toggleTrack(job: Job) {
    const entry = tracker.items.find(x => x.id === job.id);
    if (entry) {
      tracker.remove(job.id);
      toast.show('Removed from Applied', { actionLabel: 'Undo', onAction: () => tracker.restore(entry) });
    } else {
      tracker.track({ id: job.id, title: job.title, company: job.company, location: job.location, url: job.url, source: job.source, salary: job.salary });
      toast.show('Marked applied. Update its stage under My applications.', { type: 'success' });
    }
  }

  return (
    <div>
      <PageHeader
        title="Jobs"
        subtitle="Search remote and on-site jobs worldwide. Listings come from public job boards."
        action={
          <button
            type="button"
            className={ghostBtn}
            aria-expanded={showTracker}
            onClick={() => setShowTracker(s => !s)}
          >
            📋 My applications ({tracker.items.length})
          </button>
        }
      />

      {showTracker && (
        <section className="mb-6">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">My applications</h2>
          <TrackerPanel />
        </section>
      )}

      {/* Saved searches */}
      {searches.length > 0 && (
        <section className="mb-4" aria-label="Saved searches">
          <div className="flex flex-wrap gap-2">
            {searches.map(s => (
              <span
                key={s.id}
                className={`inline-flex items-center rounded-full border pl-3 pr-1 text-sm max-w-xs ${
                  submittedSig === s.id
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15'
                    : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => loadSaved(s)}
                  className="py-1.5 truncate font-medium text-gray-700 dark:text-gray-200"
                  title={s.label}
                >
                  ⭐ {s.label}
                </button>
                <button
                  type="button"
                  onClick={() => remove(s.id)}
                  aria-label={`Remove saved search ${s.label}`}
                  className="px-2 py-1.5 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
            Saved searches here stay in this browser. Alerts for new matches come from the searches saved in the phone app.
          </p>
        </section>
      )}

      {/* Search form */}
      <form
        className={`${cardCls} p-4 space-y-3 mb-6`}
        onSubmit={e => { e.preventDefault(); runSearch(); }}
        role="search"
      >
        <div className="relative">
          <input
            className={`${inputCls} pr-10`}
            placeholder="Role or keyword, e.g. React Developer"
            aria-label="Role or keyword"
            value={role}
            onChange={e => { setRole(e.target.value); setShowRoleSug(true); }}
            onFocus={() => setShowRoleSug(true)}
            onBlur={() => setShowRoleSug(false)}
            onKeyDown={e => { if (e.key === 'Escape') setShowRoleSug(false); }}
            autoComplete="off"
          />
          {role.length > 0 && (
            <button
              type="button"
              aria-label="Clear role"
              onClick={() => { setRole(''); setShowRoleSug(false); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              ✕
            </button>
          )}
          {showRoleSug && roleSuggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label="Role suggestions"
              className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-lg overflow-hidden"
            >
              {roleSuggestions.map(r => (
                <li key={r} role="option" aria-selected={false}>
                  <button
                    type="button"
                    // mousedown keeps the input from blurring (and closing the list) first
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => pickRole(r)}
                    className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    🔎 {r}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <input
          className={inputCls}
          placeholder="Company (optional), e.g. Google, TCS"
          aria-label="Company"
          value={company}
          onChange={e => setCompany(e.target.value)}
          autoComplete="off"
        />

        <div className="flex gap-2">
          <button
            type="button"
            className={`flex-1 text-left ${ghostBtn}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(o => !o)}
          >
            ⚙️ {summarizeWhere(where)}{activeFilterCount > 0 ? ` · +${activeFilterCount}` : ''}
            <span className="float-right">{filtersOpen ? '▴' : '▾'}</span>
          </button>
          <button type="submit" className={primaryBtn}>Search</button>
        </div>

        {filtersOpen && (
          <div className="pt-2 space-y-4 border-t border-gray-100 dark:border-white/10" data-testid="filters">
            <div className="flex items-center justify-between pt-2">
              <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Filters</h2>
              <button type="button" onClick={resetFilters} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
                Reset
              </button>
            </div>

            <div>
              <span className={labelCls}>Location</span>
              <button type="button" className={`w-full text-left ${inputCls}`} onClick={() => setPickerOpen(true)}>
                {summarizeWhere(where)} <span className="float-right text-gray-400">▾</span>
              </button>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Remote, all major markets, or pick up to 5 countries worldwide.
              </p>
            </div>

            <div>
              <span className={labelCls}>Job type</span>
              <Chips options={[...TYPES]} value={type} onChange={v => setFilter('type', v)} />
            </div>

            <div>
              <span className={labelCls}>Experience</span>
              <Chips options={[...LEVELS]} value={level} onChange={v => setFilter('level', v)} />
            </div>

            <div>
              <span className={labelCls}>Posted within</span>
              <Chips options={[...POSTED]} value={postedWithin} onChange={v => setFilter('postedWithin', v)} />
            </div>

            <div>
              <label className={labelCls} htmlFor="jobs-salary">Minimum salary</label>
              <input
                id="jobs-salary"
                className={inputCls}
                inputMode="numeric"
                placeholder="e.g. 800000 (optional)"
                value={salary}
                onChange={e => setFilter('salary', e.target.value)}
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                In the selected country&apos;s currency. Listings that don&apos;t state a salary are still shown.
              </p>
            </div>

            <button type="submit" className={`w-full ${primaryBtn}`} onClick={() => setFiltersOpen(false)}>
              Show results
            </button>
          </div>
        )}
      </form>

      {pickerOpen && (
        <CountryPicker where={where} onApply={w => setFilter('where', w)} onClose={() => setPickerOpen(false)} />
      )}

      {/* Results */}
      {!submitted ? (
        <div className="text-center py-16 px-6">
          <p className="text-4xl mb-3">🌍</p>
          <p className="font-semibold text-gray-800 dark:text-gray-100">Find your next role</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-md mx-auto">
            Search by role, company, location, salary, type and experience. Save a search to see which jobs are new
            the next time you open it.
          </p>
        </div>
      ) : query.isLoading ? (
        <div className="space-y-3" aria-label="Loading jobs">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={`${cardCls} h-36 animate-pulse`} />
          ))}
        </div>
      ) : query.isError ? (
        <div className="text-center py-12">
          <p className="text-4xl mb-3">😕</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">Couldn&apos;t load jobs.</p>
          <button type="button" className={`mt-3 ${ghostBtn}`} onClick={() => query.refetch()}>Try again</button>
        </div>
      ) : (
        <section aria-label="Job results">
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <p className="flex-1 text-sm text-gray-500 dark:text-gray-400" data-testid="result-count">
              {visibleJobs.length} jobs
              {tracked ? (newCount > 0 ? ` · ${newCount} new since last visit` : ' · no new since last visit') : ''}
            </p>
            {noJobsIn.length > 0 && (
              <p className="basis-full text-xs text-amber-700 dark:text-amber-300" data-testid="empty-countries">
                No jobs came back for {noJobsIn.join(', ')} right now. Try a broader role, or check again later.
              </p>
            )}
            <button
              type="button"
              onClick={toggleSaveSearch}
              aria-pressed={isSearchSaved}
              className={`rounded-full border px-3 py-1 text-sm font-semibold ${
                isSearchSaved
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
              }`}
            >
              {isSearchSaved ? '⭐ Saved search' : '☆ Save search'}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <Chips options={[...SORTS]} value={sort} onChange={v => setFilter('sort', v)} />
            {hiddenInResults > 0 && (
              <button
                type="button"
                onClick={() => setShowHidden(h => !h)}
                className="text-sm font-semibold text-indigo-600 dark:text-indigo-300"
              >
                {showHidden ? 'Hide dismissed' : `${hiddenInResults} hidden, show`}
              </button>
            )}
          </div>

          {visibleJobs.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-4xl mb-3">🔍</p>
              <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto">
                {rawJobs.length > 0
                  ? 'Everything here is filtered out. Try widening “Posted within” or showing hidden jobs.'
                  : 'No matches. Try a broader role, a different place, or clear the salary filter.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {visibleJobs.map(job => (
                <JobCard
                  key={job.id}
                  job={job}
                  isNew={isNew(job)}
                  saved={savedJobs.isSaved(job.id)}
                  hidden={statusOf(job.id) === 'hidden'}
                  stage={tracker.stageOf(job.id)}
                  onToggleSave={() => toggleSaveJob(job)}
                  onToggleTrack={() => toggleTrack(job)}
                  onToggleHide={() => toggleHide(job)}
                />
              ))}
            </div>
          )}

          {query.isFetchingNextPage ? (
            <p className="text-center text-sm text-gray-500 dark:text-gray-400 py-4">Loading more…</p>
          ) : query.hasNextPage ? (
            <div className="text-center mt-4">
              <button type="button" className={ghostBtn} onClick={() => query.fetchNextPage()}>Load more</button>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
