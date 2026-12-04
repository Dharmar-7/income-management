import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import CoachView from './CoachView';

export const metadata = { title: 'Investment Coach' };

export default async function CoachPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-6xl mx-auto px-6 py-8">
        <CoachView />
      </div>
    </main>
  );
}
