'use client';

// Compact "Couldn't load — Try again" for one dashboard card (the full-size
// LoadError from ui.tsx is too big to repeat in every card).
export function CardError({ what, onRetry, className = '' }: { what: string; onRetry: () => void; className?: string }) {
  return (
    <div role="alert" className={`flex flex-col items-center justify-center gap-2 py-6 text-center ${className}`}>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        <span aria-hidden>⚠️ </span>Couldn’t load {what}.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-full border border-gray-200 dark:border-gray-600 px-4 py-1.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
      >
        Try again
      </button>
    </div>
  );
}

// Links into the Transactions list, using its URL filter contract
// (see app/transactions/txFilters.ts).
const p2 = (n: number) => String(n).padStart(2, '0');
export function monthRangeHref(year: number, monthIndex: number, type?: string) {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  const qs = new URLSearchParams();
  if (type) qs.set('type', type);
  qs.set('period', 'custom');
  qs.set('from', `${year}-${p2(monthIndex + 1)}-01`);
  qs.set('to', `${year}-${p2(monthIndex + 1)}-${p2(last)}`);
  return `/transactions?${qs}`;
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
