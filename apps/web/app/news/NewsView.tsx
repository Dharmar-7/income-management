'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { Chips, cardCls, ghostBtn, inputCls, primaryBtn } from '@/components/ui';
import {
  relativeTime, safeHref, toSavedArticle, useSavedArticles, type NewsItem,
} from '@/lib/explore';

// 📰 News — web twin of the phone's News tab. Headlines come from our server
// (GET /news/feed), because the browser can't read publisher feeds directly.
// Searching pulls the wide "all" pool once, then filters it in the browser.

export type NewsCategory = 'top' | 'markets' | 'tech' | 'science';

export const NEWS_CATEGORIES: { value: NewsCategory; label: string }[] = [
  { value: 'top', label: '⭐ Top' },
  { value: 'markets', label: '📈 Markets' },
  { value: 'tech', label: '💻 Tech' },
  { value: 'science', label: '🔬 Science' },
];

// Each world gets a colour so a story's dot hints where it came from.
const DOT: Record<NewsCategory, string> = {
  top: 'bg-orange-500',
  markets: 'bg-teal-500',
  tech: 'bg-indigo-500',
  science: 'bg-violet-500',
};
const dotFor = (item: NewsItem, selected: NewsCategory) => DOT[item.category ?? selected];

// Same rule as the phone: every word must appear in the title, summary or source.
export function matchesNewsQuery(item: Pick<NewsItem, 'title' | 'summary' | 'source'>, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = `${item.title} ${item.summary} ${item.source}`.toLowerCase();
  return terms.every(t => hay.includes(t));
}

export type ReaderFrom = 'news' | 'saved' | 'watchlist';

// Link to the in-app reader. The summary is kept short: it's only a fallback.
export function readerHref(p: { url: string; title?: string; source?: string; summary?: string; from?: ReaderFrom }): string {
  const qs = new URLSearchParams({ url: p.url });
  if (p.title) qs.set('title', p.title);
  if (p.source) qs.set('source', p.source);
  if (p.summary) qs.set('summary', p.summary.slice(0, 400));
  if (p.from) qs.set('from', p.from);
  return `/news/read?${qs.toString()}`;
}

// Share sheet when the browser has one, else copy the link.
export async function shareLink(
  title: string,
  url: string,
  toast: { show: (m: string, o?: { type?: 'success' | 'error' | 'info' }) => void },
) {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url });
    } catch { /* closed the share sheet */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.show('Link copied', { type: 'success' });
  } catch {
    toast.show('Couldn’t copy the link', { type: 'error' });
  }
}

export function useNewsFeed(category: NewsCategory | 'all', enabled = true) {
  const { getToken } = useAuth();
  return useQuery({
    queryKey: ['news-feed', category],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<NewsItem[]>(`/news/feed?category=${category}`, token!);
    },
    staleTime: 5 * 60_000,
    enabled,
  });
}

export default function NewsView({ initialQuery = '' }: { initialQuery?: string }) {
  const toast = useToast();
  const saved = useSavedArticles();
  const [category, setCategory] = useState<NewsCategory>('top');
  const [search, setSearch] = useState(initialQuery);
  const term = search.trim();
  const searching = term.length > 0;

  const feed = useNewsFeed(category, !searching);
  const pool = useNewsFeed('all', searching);
  const active = searching ? pool : feed;

  const items = useMemo(() => {
    if (!searching) return feed.data ?? [];
    return (pool.data ?? []).filter(i => matchesNewsQuery(i, term));
  }, [searching, term, feed.data, pool.data]);

  // Keep ?q= in the address bar, so coming back or sharing keeps the search.
  useEffect(() => {
    const url = term ? `/news?q=${encodeURIComponent(term)}` : '/news';
    window.history.replaceState(window.history.state, '', url);
  }, [term]);

  function toggleSave(item: NewsItem) {
    const payload = toSavedArticle(item);
    const nowSaved = saved.toggle(payload);
    if (nowSaved) toast.show('Saved ✓', { type: 'success' });
    else toast.show('Removed from saved', { actionLabel: 'Undo', onAction: () => saved.toggle(payload) });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">📰 News</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">Live headlines. Open any story to read it here, without ads.</p>
        </div>
        <button onClick={() => active.refetch()} disabled={active.isFetching} className={ghostBtn}>
          {active.isFetching ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </div>

      <div className="space-y-3">
        <div className="relative">
          <input
            type="search"
            aria-label="Search news"
            placeholder="Search news: a company, ticker, topic…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className={`${inputCls} pr-10`}
          />
          {searching && (
            <button
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              ✕
            </button>
          )}
        </div>
        {searching ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">Searching all feeds for “{term}”</p>
        ) : (
          <Chips options={NEWS_CATEGORIES} value={category} onChange={setCategory} />
        )}
      </div>

      {active.isLoading ? (
        <NewsSkeleton />
      ) : items.length === 0 ? (
        <div className={`${cardCls} p-10 text-center space-y-3`}>
          <div className="text-4xl">{searching ? '🔍' : '📰'}</div>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {active.isError
              ? 'Couldn’t load the news right now.'
              : searching
                ? `No stories match “${term}”. Try a different word.`
                : 'No stories right now.'}
          </p>
          <button onClick={() => active.refetch()} className={primaryBtn}>Try again</button>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {items.map(item => {
            const when = relativeTime(item.published);
            const href = safeHref(item.link);
            const isSaved = saved.isSaved(item.id);
            return (
              <li key={item.id} className={`${cardCls} p-4 flex flex-col`}>
                <div className="flex items-center gap-2 text-xs mb-1.5">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dotFor(item, category)}`} aria-hidden />
                  <span className="font-semibold text-gray-600 dark:text-gray-300 truncate">{item.source}</span>
                  {when && <span className="text-gray-400">· {when}</span>}
                </div>
                {href ? (
                  <Link
                    href={readerHref({ url: href, title: item.title, source: item.source, summary: item.summary, from: 'news' })}
                    className="group flex-1"
                  >
                    <h2 className="font-bold text-gray-900 dark:text-white leading-snug group-hover:text-indigo-600 dark:group-hover:text-indigo-300">
                      {item.title}
                    </h2>
                    {item.summary && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 line-clamp-3">{item.summary}</p>}
                  </Link>
                ) : (
                  <div className="flex-1">
                    <h2 className="font-bold text-gray-900 dark:text-white leading-snug">{item.title}</h2>
                    {item.summary && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 line-clamp-3">{item.summary}</p>}
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 mt-3">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline truncate">
                      Open original ↗
                    </a>
                  ) : <span />}
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => toggleSave(item)}
                      aria-label={isSaved ? 'Remove from saved' : 'Save'}
                      aria-pressed={isSaved}
                      className={`text-lg leading-none ${isSaved ? 'text-amber-500' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'}`}
                    >
                      {isSaved ? '★' : '☆'}
                    </button>
                    {href && (
                      <button
                        onClick={() => shareLink(item.title, href, toast)}
                        aria-label="Share"
                        className="text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                      >
                        Share
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function NewsSkeleton() {
  return (
    <ul className="grid gap-3 md:grid-cols-2" aria-label="Loading news">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className={`${cardCls} p-4 space-y-2 animate-pulse`}>
          <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
          <div className="h-4 w-full rounded bg-gray-200 dark:bg-gray-700" />
          <div className="h-4 w-4/5 rounded bg-gray-200 dark:bg-gray-700" />
          <div className="h-3 w-full rounded bg-gray-100 dark:bg-gray-800" />
        </li>
      ))}
    </ul>
  );
}
