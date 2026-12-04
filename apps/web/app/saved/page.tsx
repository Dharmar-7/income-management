import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import SavedView, { type SavedTab } from './SavedView';

export const metadata = { title: 'Saved' };

const TABS: SavedTab[] = ['jobs', 'applied', 'articles'];

export default async function SavedPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Deep link, e.g. /saved?tab=articles (the reader's back link).
  const { tab } = await searchParams;
  const initialTab = TABS.find(t => t === tab) ?? 'jobs';

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <SavedView initialTab={initialTab} />
      </div>
    </main>
  );
}
