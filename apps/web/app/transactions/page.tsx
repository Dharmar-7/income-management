import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import TransactionList from './TransactionList';
import AppNav from '@/components/AppNav';

export const metadata = { title: 'Transactions' };

type Params = Record<string, string | string[] | undefined>;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  // Quick add, e.g. /transactions?add=income opens the Add form with Income picked.
  // Filters come in the query string too (?type=DEBIT&period=month… — see
  // txFilters.ts for the full contract), e.g. from the Dashboard's numbers.
  const params = await searchParams;
  const { add } = params;
  const initialAdd = add === 'expense' ? 'DEBIT' : add === 'income' ? 'CREDIT' : undefined;

  return (
    <main className="min-h-screen">
      <AppNav />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <TransactionList initialAdd={initialAdd} initialSearch={params} />
      </div>
    </main>
  );
}
