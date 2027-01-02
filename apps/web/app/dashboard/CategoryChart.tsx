'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDashboard } from '@/lib/useDashboard';
import { CardError } from './cardError';

// recharts is heavy: load it after the page, with a placeholder meanwhile.
const CategoryPie = dynamic(() => import('./charts/CategoryPie'), {
  ssr: false,
  loading: () => <div className="h-[200px] bg-gray-100 dark:bg-gray-700 animate-pulse rounded-full mx-auto w-[180px]" />,
});

// 20 vibrant, high-saturation colours — ordered to maximise contrast between neighbours.
const COLORS = [
  '#6366f1', // indigo
  '#f97316', // orange
  '#06b6d4', // cyan
  '#ef4444', // red
  '#22c55e', // green
  '#ec4899', // pink
  '#eab308', // yellow
  '#8b5cf6', // violet
  '#14b8a6', // teal
  '#f43f5e', // rose
  '#3b82f6', // blue
  '#d946ef', // fuchsia
  '#84cc16', // lime
  '#0ea5e9', // sky
  '#fb923c', // amber
  '#a855f7', // purple
  '#2dd4bf', // emerald
  '#f472b6', // light pink
  '#facc15', // gold
  '#64748b', // slate
];

// A category's spending this month in the Transactions list.
function categoryHref(id?: string) {
  return id ? `/transactions?type=DEBIT&categoryId=${encodeURIComponent(id)}&period=month` : undefined;
}

export default function CategoryChart() {
  const { data, isLoading, error, refetch } = useDashboard();
  const router = useRouter();

  const chartData = (data?.categories ?? []).map(d => ({
    name: `${d.category.icon} ${d.category.name}`,
    value: d.total,
    href: categoryHref((d.category as { id?: string }).id),
  }));

  const total = chartData.reduce((sum, d) => sum + d.value, 0);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 border border-gray-200 dark:border-gray-700">
      <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-4">Spending by Category</h3>

      {isLoading ? (
        <div className="h-60 bg-gray-100 dark:bg-gray-700 animate-pulse rounded-xl" />
      ) : error ? (
        <CardError what="spending by category" onRetry={() => refetch()} className="h-48" />
      ) : chartData.length === 0 ? (
        <div className="h-48 flex items-center justify-center text-sm text-gray-400 dark:text-gray-500">
          No spending data yet. Import transactions to see breakdown.
        </div>
      ) : (
        <div>
          <CategoryPie
            data={chartData.map(({ name, value }) => ({ name, value }))}
            colors={COLORS}
            onSlice={i => { const h = chartData[i]?.href; if (h) router.push(h); }}
          />

          {/* Custom legend with percentage — each row opens that category's transactions */}
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 mt-3">
            {chartData.map((d, i) => {
              const pct = total > 0 ? ((d.value / total) * 100).toFixed(0) : 0;
              const inner = (
                <>
                  <span
                    aria-hidden
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: COLORS[i % COLORS.length] }}
                  />
                  <span className="text-gray-600 dark:text-gray-300 truncate flex-1">{d.name}</span>
                  <span className="text-gray-400 dark:text-gray-500 text-xs font-medium">{pct}%</span>
                </>
              );
              return (
                <li key={i}>
                  {d.href ? (
                    <Link
                      href={d.href}
                      aria-label={`${d.name}: ${pct}% of spending — see transactions`}
                      className="flex items-center gap-2 text-sm rounded-lg px-1.5 py-1 -mx-1.5 hover:bg-gray-50 dark:hover:bg-white/5"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-2 text-sm px-1.5 py-1 -mx-1.5">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
