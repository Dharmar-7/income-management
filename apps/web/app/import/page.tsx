import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import ImportView from './ImportView';

export const metadata = { title: 'Import statement' };

export default async function ImportPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-2xl mx-auto py-8 px-6">
        <ImportView />
      </div>
    </main>
  );
}
