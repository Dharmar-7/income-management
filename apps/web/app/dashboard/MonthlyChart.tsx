'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDashboard } from '@/lib/useDashboard';
import { CardError, MONTHS, monthRangeHref } from './cardError';

// recharts is heavy: load it after the page, with a placeholder meanwhile.
const MonthlyBars = dynamic(() => import('./charts/MonthlyBars'), {
  ssr: false,
  loading: () => <div className="h-[220px] bg-gray-100 dark:bg-gray-700 animate-pulse rounded-xl" />,
});

export default function MonthlyChart() {
  const { data, isLoading, error, refetch } = useDashboard();
  const router = useRouter();
  const monthly = data?.monthly ?? [];

  // A bar opens that month's income or expenses in Transactions.
  function openBar(i: number, type: 'CREDIT' | 'DEBIT') {
    const m = monthly[i];
    const idx = m ? MONTHS.indexOf(m.month) : -1;
    if (m && idx >= 0) router.push(monthRangeHref(m.year, idx, type));
  }

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 border border-gray-200 dark:border-gray-700">
      <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-4">Income vs Expenses (6 months)</h3>

      {isLoading ? (
        <div className="h-48 bg-gray-100 dark:bg-gray-700 animate-pulse rounded-xl" />
      ) : error ? (
        <CardError what="the monthly chart" onRetry={() => refetch()} className="h-48" />
      ) : (
        <>
          <MonthlyBars data={monthly} onBar={openBar} />
          {/* Keyboard-friendly way in: each month's transactions */}
          <nav aria-label="Transactions by month" className="mt-2 flex flex-wrap items-center gap-1 text-xs">
            <span className="text-gray-400 dark:text-gray-500 mr-1">See:</span>
            {monthly.map(m => {
              const idx = MONTHS.indexOf(m.month);
              return idx < 0 ? null : (
                <Link
                  key={`${m.year}-${m.month}`}
                  href={monthRangeHref(m.year, idx)}
                  aria-label={`${m.month} ${m.year} transactions`}
                  className="rounded-full px-2 py-0.5 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10 hover:text-gray-800 dark:hover:text-gray-100"
                >
                  {m.month}
                </Link>
              );
            })}
          </nav>
        </>
      )}
    </div>
  );
}
