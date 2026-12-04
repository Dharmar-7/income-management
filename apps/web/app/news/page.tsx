import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import NewsView from './NewsView';

export const metadata = { title: 'News' };

export default async function NewsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Deep link, e.g. /news?q=Infosys (from the Watchlist).
  const { q } = await searchParams;
  const initialQuery = typeof q === 'string' ? q.slice(0, 100) : '';

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <NewsView initialQuery={initialQuery} />
      </div>
    </main>
  );
}
