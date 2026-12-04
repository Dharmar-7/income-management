import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import BrainView, { type BrainTab } from './BrainView';

export const metadata = { title: 'Velora Brain' };

const TABS: BrainTab[] = ['ask', 'insights', 'planners', 'tax'];

export default async function BrainPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Deep link, e.g. /brain?tab=planners
  const { tab } = await searchParams;
  const initialTab = TABS.find(t => t === tab) ?? 'ask';

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <BrainView initialTab={initialTab} />
      </div>
    </main>
  );
}
