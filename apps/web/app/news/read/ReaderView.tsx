'use client';

import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { cardCls, primaryBtn } from '@/components/ui';
import { safeHref, toSavedArticle, useSavedArticles } from '@/lib/explore';
import { shareLink, type ReaderFrom } from '../NewsView';

// In-app reader: the full article as clean text, no ads or pop-ups. The server
// (GET /news/article) returns plain text blocks; they are shown as text only,
// never as HTML.

export interface Article {
  url: string;
  title: string;
  byline: string | null;
  siteName: string | null;
  published: string | null;
  image: string | null;
  blocks: { type: 'p' | 'h' | 'li' | 'quote'; text: string }[];
  wordCount: number;
  partial: boolean; // only a teaser came back (paywall / site blocks apps)
}

export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 200));

const BACK: Record<ReaderFrom, { href: string; label: string }> = {
  news: { href: '/news', label: 'News' },
  saved: { href: '/saved?tab=articles', label: 'Saved' },
  watchlist: { href: '/watchlist', label: 'Watchlist' },
};

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export default function ReaderView({ url, title: paramTitle, source: paramSource, summary, from = 'news' }: {
  url?: string; title?: string; source?: string; summary?: string; from?: ReaderFrom;
}) {
  const { getToken } = useAuth();
  const toast = useToast();
  const saved = useSavedArticles();
  const link = safeHref(url);

  const q = useQuery({
    queryKey: ['article', link],
    enabled: !!link,
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<Article>(`/news/article?url=${encodeURIComponent(link!)}`, token!);
    },
    staleTime: 6 * 60 * 60_000, // articles rarely change; the server caches too
    gcTime: 24 * 60 * 60_000,
    retry: 1,
  });
  const a = q.data;

  const back = BACK[from];
  const original = safeHref(a?.url) ?? link;
  const title = a?.title || paramTitle || '';
  const source = a?.siteName || paramSource || (link ? hostOf(link) : '');
  const date = a?.published && !Number.isNaN(Date.parse(a.published))
    ? new Date(a.published).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  const isSaved = link ? saved.isSaved(link) : false;

  // Go back to the exact page we came from (keeps a News search), else to its section.
  function goBack(e: React.MouseEvent) {
    if (window.history.length > 1) {
      e.preventDefault();
      window.history.back();
    }
  }

  function toggleSave() {
    if (!link) return;
    const payload = toSavedArticle({ id: link, title: title || link, summary: summary ?? '', link, source, published: null });
    if (saved.toggle(payload)) toast.show('Saved ✓', { type: 'success' });
    else toast.show('Removed from saved', { actionLabel: 'Undo', onAction: () => saved.toggle(payload) });
  }

  const readOn = `Read on ${source || 'the website'} ↗`;

  if (!link) {
    return (
      <div className={`${cardCls} p-8 text-center space-y-3`}>
        <p className="text-sm text-gray-500 dark:text-gray-400">This article link is missing or not valid.</p>
        <Link href={back.href} className={`inline-block ${primaryBtn}`}>Back to {back.label}</Link>
      </div>
    );
  }

  return (
    <article className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap border-b border-gray-200 dark:border-white/10 pb-3">
        <Link href={back.href} onClick={goBack} className="text-sm font-bold text-indigo-600 dark:text-indigo-300 hover:underline">
          ‹ Back to {back.label}
        </Link>
        <div className="flex items-center gap-4 text-sm">
          <button
            onClick={toggleSave}
            aria-pressed={isSaved}
            className={`font-semibold ${isSaved ? 'text-amber-500' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}`}
          >
            {isSaved ? '★ Saved' : '☆ Save'}
          </button>
          <button onClick={() => shareLink(title, original!, toast)} className="font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
            Share
          </button>
          <a href={original} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">
            Open original ↗
          </a>
        </div>
      </div>

      <header className="space-y-2">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {[source, date, a ? `${readingMinutes(a.wordCount)} min read` : null].filter(Boolean).join(' · ')}
        </p>
        {title && <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight text-gray-900 dark:text-white">{title}</h1>}
        {a?.byline && <p className="text-sm text-gray-500 dark:text-gray-400">{a.byline}</p>}
      </header>

      {safeHref(a?.image) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={safeHref(a?.image)} alt="" referrerPolicy="no-referrer" className="w-full aspect-video object-cover rounded-xl bg-gray-100 dark:bg-gray-800" />
      )}

      {q.isLoading && (
        <div className="space-y-3 animate-pulse" aria-label="Loading article">
          {[100, 96, 100, 88, 100, 92, 70].map((w, i) => (
            <div key={i} className="h-3.5 rounded bg-gray-200 dark:bg-gray-700" style={{ width: `${w}%` }} />
          ))}
        </div>
      )}

      {q.isError && (
        <div className={`${cardCls} p-5 space-y-3`}>
          <p className="font-bold text-gray-900 dark:text-white">Couldn’t load this article here.</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">Some sites don’t allow it. You can still read it on their website.</p>
          {summary && <p className="text-base leading-relaxed text-gray-800 dark:text-gray-200">{summary}</p>}
          <div className="flex items-center gap-4 flex-wrap pt-1">
            <a href={original} target="_blank" rel="noopener noreferrer" className={`inline-block ${primaryBtn}`}>{readOn}</a>
            <button onClick={() => q.refetch()} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Try again</button>
          </div>
        </div>
      )}

      {a && (
        <div className="space-y-4 text-[17px] leading-8 text-gray-800 dark:text-gray-200">
          {a.blocks.map((b, i) => {
            if (b.type === 'h') return <h2 key={i} className="text-xl font-bold text-gray-900 dark:text-white pt-2">{b.text}</h2>;
            if (b.type === 'li') return <p key={i} className="pl-4">•&nbsp; {b.text}</p>;
            if (b.type === 'quote') {
              return <blockquote key={i} className="italic text-gray-600 dark:text-gray-400 border-l-4 border-indigo-400 pl-4">{b.text}</blockquote>;
            }
            return <p key={i}>{b.text}</p>;
          })}
        </div>
      )}

      {a?.partial && (
        <div className={`${cardCls} p-5 space-y-3`}>
          <p className="font-bold text-gray-900 dark:text-white">Only part of this story could be loaded</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            The site may need a subscription or limit reading in apps. Open the original to read it all.
          </p>
          <a href={original} target="_blank" rel="noopener noreferrer" className={`inline-block ${primaryBtn}`}>{readOn}</a>
        </div>
      )}

      {a && !a.partial && (
        <p className="text-center pt-2">
          <a href={original} target="_blank" rel="noopener noreferrer" className="text-sm text-gray-500 dark:text-gray-400 hover:underline">
            View original on {source || 'the website'} ↗
          </a>
        </p>
      )}
    </article>
  );
}
