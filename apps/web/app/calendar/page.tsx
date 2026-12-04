import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import CalendarManager from './CalendarManager';

export const metadata = { title: 'Calendar' };

export default async function CalendarPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <CalendarManager />
      </div>
    </main>
  );
}
