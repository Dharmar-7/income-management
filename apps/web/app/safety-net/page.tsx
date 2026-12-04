import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import SafetyNetManager from './SafetyNetManager';

export const metadata = { title: 'Safety Net' };

export default async function SafetyNetPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-6xl mx-auto px-6 py-8">
        <SafetyNetManager />
      </div>
    </main>
  );
}
