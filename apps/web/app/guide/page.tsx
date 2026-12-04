import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import GuideView from './GuideView';

export const metadata = { title: 'Guide' };

export default async function GuidePage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-4xl mx-auto px-6 py-8">
        <GuideView />
      </div>
    </main>
  );
}
