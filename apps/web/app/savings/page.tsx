import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import AppNav from '@/components/AppNav';
import SavingsManager from './SavingsManager';

export const metadata = { title: 'Savings & Investments' };

// ?add=goal (e.g. the Coach's "Add a goal") opens the add-goal modal.
export default async function SavingsPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');
  const { add } = await searchParams;

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Investments & Savings</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Track your portfolio across platforms, mutual funds, post office, gold and more.
          </p>
        </div>
        <SavingsManager autoOpenAddGoal={add === 'goal'} />
      </div>
    </main>
  );
}
