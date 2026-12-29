import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import TransactionList from './TransactionList';
import AppNav from '@/components/AppNav';

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ add?: string | string[] }> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Quick add, e.g. /transactions?add=income opens the Add form with Income picked.
  const { add } = await searchParams;
  const initialAdd = add === 'expense' ? 'DEBIT' : add === 'income' ? 'CREDIT' : undefined;

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <TransactionList initialAdd={initialAdd} />
      </div>
    </main>
  );
}
