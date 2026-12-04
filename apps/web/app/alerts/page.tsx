import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import AlertsView from './AlertsView';

export const metadata = { title: 'Alerts' };

export default async function AlertsPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-2xl mx-auto px-6 py-8">
        <AlertsView />
      </div>
    </main>
  );
}
