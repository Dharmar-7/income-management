'use client';

import { useDashboard } from '@/lib/useDashboard';
import { formatINR } from '@/components/ui';

const SHORT = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Net worth (cash + investments) with a small month-by-month bar sparkline,
// as on the phone's Home → Growth.
export default function NetWorthCard() {
  const { data } = useDashboard();
  const nw = data?.networth;
  if (!nw) return null;
  const max = Math.max(...nw.history.map(h => h.netWorth), 1);

  return (
    <section
      aria-label="Net worth"
      className="rounded-2xl p-6 text-white shadow-lg shadow-black/10 bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600"
    >
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm font-medium text-white/80">💎 Net Worth</p>
          <p className="text-3xl font-bold tracking-tight mt-1">{formatINR(nw.netWorth)}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-white/85">
            <span>💵 Cash {formatINR(nw.cash)}</span>
            <span>📊 Investments {formatINR(nw.investments)}</span>
          </div>
        </div>
        {nw.history.length > 1 && (
          <div className="flex items-end gap-1.5 h-16 min-w-[160px] flex-1 max-w-sm" aria-label="Net worth by month">
            {nw.history.map((h, i) => (
              <div key={i} className="flex-1 h-full flex items-end" title={`${SHORT[h.month] ?? ''} ${h.year}: ${formatINR(h.netWorth)}`}>
                <div
                  data-testid="networth-bar"
                  className="w-full rounded-t bg-white/70"
                  style={{ height: `${Math.max(4, (Math.max(h.netWorth, 0) / max) * 100)}%` }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
