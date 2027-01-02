'use client';

import Link from 'next/link';
import { useDashboard } from '@/lib/useDashboard';
import { formatINR } from '@/components/ui';

export default function SummaryCards() {
  const { data, isLoading, error, refetch } = useDashboard();
  const summary = data?.summary;

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[1, 2, 3].map(i => (
          <div key={i} className="rounded-2xl p-6 animate-pulse bg-gray-100 dark:bg-gray-700 h-28" />
        ))}
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div role="alert" className="bg-white dark:bg-gray-800 rounded-2xl p-6 border border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          <span aria-hidden>⚠️ </span>Couldn’t load this month’s summary. Check your connection — if Velora was idle, the server may still be waking up.
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          Try again
        </button>
      </div>
    );
  }

  // Income / expenses open this month's matching transactions.
  const cards = [
    {
      label: 'Total Income',
      value: formatINR(summary.totalIncome),
      icon: '💰',
      gradient: 'from-emerald-500 to-teal-600',
      href: '/transactions?type=CREDIT&period=month',
    },
    {
      label: 'Total Expenses',
      value: formatINR(summary.totalExpenses),
      icon: '💸',
      gradient: 'from-rose-500 to-pink-600',
      href: '/transactions?type=DEBIT&period=month',
    },
    {
      label: 'Net Savings',
      value: formatINR(summary.netSavings),
      icon: summary.netSavings >= 0 ? '📈' : '📉',
      gradient: summary.netSavings >= 0 ? 'from-violet-500 to-indigo-600' : 'from-orange-500 to-amber-600',
      href: undefined,
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {cards.map(card => {
        const body = (
          <>
            <div className="flex items-center gap-2 mb-3">
              <span className="text-2xl" aria-hidden>{card.icon}</span>
              <span className="text-sm text-white/80 font-medium">{card.label}</span>
              {card.href && <span aria-hidden className="ml-auto text-white/60 group-hover:text-white transition-colors">›</span>}
            </div>
            <div className="text-3xl font-bold tracking-tight">{card.value}</div>
          </>
        );
        const cls = `bg-gradient-to-br ${card.gradient} rounded-2xl p-6 text-white shadow-lg shadow-black/10`;
        return card.href ? (
          <Link
            key={card.label}
            href={card.href}
            title={`See this month’s ${card.label === 'Total Income' ? 'income' : 'expenses'}`}
            className={`${cls} group block transition-transform hover:-translate-y-0.5`}
          >
            {body}
          </Link>
        ) : (
          <div key={card.label} className={cls}>{body}</div>
        );
      })}
    </div>
  );
}
