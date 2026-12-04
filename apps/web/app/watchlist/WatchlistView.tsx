'use client';

import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { cardCls, ghostBtn, primaryBtn } from '@/components/ui';

// 👀 Watchlist — a read-only view of the terms the phone follows. The phone
// owns this list and replaces the server copy whenever it syncs, so the
// website must not edit it (changes made here would be lost).

interface WatchTerm { clientId: string; term: string }

const pill =
  'px-3 py-1.5 rounded-full text-xs font-bold border border-gray-200 dark:border-gray-600 text-indigo-600 dark:text-indigo-300 hover:bg-gray-50 dark:hover:bg-gray-700';

export default function WatchlistView() {
  const { getToken } = useAuth();
  const q = useQuery({
    queryKey: ['watchlist'],
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<WatchTerm[]>('/watchlist', token!);
    },
    staleTime: 60_000,
  });
  const items = q.data ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">👀 Watchlist</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">Companies and topics you follow for news and jobs.</p>
        </div>
        <button onClick={() => q.refetch()} disabled={q.isFetching} className={ghostBtn}>
          {q.isFetching ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-300 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 px-4 py-3">
        📱 Add or remove terms in the phone app (More → Watchlist). Alerts for fresh news and new jobs arrive on your phone.
      </p>

      {q.isLoading ? (
        <ul className="space-y-2 animate-pulse" aria-label="Loading watchlist">
          {[0, 1, 2].map(i => <li key={i} className={`${cardCls} h-14`} />)}
        </ul>
      ) : q.isError ? (
        <div className={`${cardCls} p-8 text-center space-y-3`}>
          <p className="text-sm text-gray-500 dark:text-gray-400">Couldn’t load your watchlist.</p>
          <button onClick={() => q.refetch()} className={primaryBtn}>Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className={`${cardCls} p-10 text-center space-y-2`}>
          <div className="text-4xl">👀</div>
          <p className="font-bold text-gray-900 dark:text-white">Nothing watched yet</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto">
            In the phone app, go to More → Watchlist and add a company or topic. Velora will alert you on your
            phone when there’s fresh news about it, or new jobs that match. Your terms will show up here too.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map(w => (
            <li key={w.clientId} className={`${cardCls} p-4 flex items-center gap-3 flex-wrap`}>
              <span className="flex-1 min-w-0 font-bold text-gray-900 dark:text-white truncate">👀 {w.term}</span>
              <Link href={`/news?q=${encodeURIComponent(w.term)}`} className={pill}>📰 News</Link>
              <Link href={`/jobs?q=${encodeURIComponent(w.term)}`} className={pill}>💼 Jobs</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
