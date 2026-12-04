import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import JobsView from './JobsView';

export const metadata = { title: 'Jobs' };

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Deep link, e.g. /jobs?q=Google (from the watchlist and other pages).
  const { q } = await searchParams;
  const term = (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 100) || undefined;

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <JobsView initialQuery={term} />
      </div>
    </main>
  );
}
