import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import RecurringManager from './RecurringManager';

export const metadata = { title: 'Recurring' };

export default async function RecurringPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <RecurringManager />
      </div>
    </main>
  );
}
