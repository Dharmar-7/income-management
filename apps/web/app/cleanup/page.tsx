import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import CleanupView from './CleanupView';

export const metadata = { title: 'Fix names & categories' };

export default async function CleanupPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-3xl mx-auto px-6 py-8">
        <CleanupView />
      </div>
    </main>
  );
}
