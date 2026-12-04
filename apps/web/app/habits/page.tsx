import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import HabitsManager from './HabitsManager';

export const metadata = { title: 'Habits' };

export default async function HabitsPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <HabitsManager />
      </div>
    </main>
  );
}
