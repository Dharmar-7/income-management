import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import StockCheckView from './StockCheckView';

export const metadata = { title: 'Stock Check' };

export default async function StockCheckPage() {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-6xl mx-auto px-6 py-8">
        <StockCheckView />
      </div>
    </main>
  );
}
