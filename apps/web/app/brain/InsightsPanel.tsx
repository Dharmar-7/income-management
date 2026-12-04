'use client';

import { useMemo } from 'react';
import { buildInsights } from '@income/core/brain/insights';
import { paceTitle } from '@income/core/brain/ask';
import { inr, shortDate } from '@income/core/brain/core';
import type { BrainData } from '@/lib/brainData';
import { Card, Muted, Faint, Big, ListRow, Empty, tone } from './ui';

// 💡 Insights — what your own numbers say this month. Each card only appears
// when there's enough data behind it.

export default function InsightsPanel({ data }: { data: BrainData }) {
  const m = useMemo(() => buildInsights(data.txs, data.categories, new Date()), [data.txs, data.categories]);

  if (!m.hasData) {
    return (
      <Card>
        <Empty
          emoji="📥"
          text="No transactions yet. Import a statement or add a few and your insights will appear here."
          action="Import a statement"
          href="/import"
        />
      </Card>
    );
  }

  const maxSpend = Math.max(...m.series.map(x => x.spend), 1);
  const ratePct = m.lastMonthSavings?.rate;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {/* This month + pace */}
        <Card title={`📍 ${m.thisMonth.label}`}>
          <Big>{inr(m.thisMonth.spend)}</Big>
          <Muted>spent so far this month</Muted>
          {m.pace && (
            <div className="space-y-1 pt-1">
              <p className={`text-[15px] font-extrabold ${m.pace.pacePct > 110 ? tone.warning : m.pace.pacePct < 90 ? tone.success : tone.text}`}>
                {paceTitle(m.pace.pacePct)}
              </p>
              <Muted>
                By day {m.pace.day} you usually spend {inr(m.pace.usualByToday)}. Expect about {inr(m.pace.forecast)} by month-end (usual {inr(m.pace.usualMonth)}).
              </Muted>
              {m.pace.bigOneOff && <Faint>Mostly one purchase: {m.pace.bigOneOff.merchant}, {inr(m.pace.bigOneOff.amount)}.</Faint>}
              {m.pace.early && <Faint>Early in the month, so this is a rough guide.</Faint>}
            </div>
          )}
          {m.thisMonth.topCategories.length > 0 && (
            <div className="space-y-0.5">
              {m.thisMonth.topCategories.map(t => (
                <ListRow
                  key={t.category.id}
                  label={`${t.category.icon} ${t.category.name}`}
                  value={inr(t.amount)}
                  sub={`${t.count} transaction${t.count === 1 ? '' : 's'}`}
                />
              ))}
            </div>
          )}
        </Card>

        {/* 6-month trend */}
        <Card title="📊 Last 6 months">
          <div className="flex items-end gap-3 h-40" role="img" aria-label="Monthly spending, last 6 months">
            {m.series.map(x => (
              <div key={x.label} className="flex-1 flex flex-col items-center h-full" title={`${x.label}: ${inr(x.spend)}`}>
                <div className="flex-1 w-[70%] flex items-end">
                  <div
                    className={`w-full rounded-t-md ${x.hasData ? 'bg-gradient-to-t from-violet-600 to-indigo-500' : 'bg-gray-200 dark:bg-gray-700'}`}
                    style={{ height: `${Math.max(3, (x.spend / maxSpend) * 100)}%` }}
                  />
                </div>
                <span className="mt-1 text-[11px] font-semibold text-gray-400 dark:text-gray-500">{x.short}</span>
              </div>
            ))}
          </div>
          <Faint>Monthly spending (debits minus refunds). Investments and transfers aren&apos;t counted.</Faint>
        </Card>

        {/* Savings rate */}
        {m.lastMonthSavings && ratePct != null && (
          <Card title={`💰 Savings rate, ${m.lastMonthSavings.label}`}>
            <Big color={ratePct >= 20 ? 'success' : ratePct >= 0 ? 'warning' : 'danger'}>{Math.round(ratePct)}%</Big>
            <Muted>
              Earned {inr(m.lastMonthSavings.income)}, spent {inr(m.lastMonthSavings.spend)}: {m.lastMonthSavings.saved >= 0 ? 'kept' : 'overspent by'} {inr(Math.abs(m.lastMonthSavings.saved))}.
              {m.avgSavingsRate != null ? ` Your 3-month average is ${Math.round(m.avgSavingsRate)}%.` : ''}
            </Muted>
            <Faint>{ratePct >= 20 ? '20%+ is a strong habit. 👍' : 'Aim for 20%+ of income if you can.'}</Faint>
          </Card>
        )}

        {/* Category changes */}
        {m.changes.changes.length > 0 && (
          <Card title={`📈 What changed in ${m.changes.monthLabel}`}>
            <div className="space-y-0.5">
              {m.changes.changes.map(ch => (
                <ListRow
                  key={ch.category.id}
                  label={`${ch.category.icon} ${ch.category.name}`}
                  value={`${ch.diff > 0 ? '+' : '−'}${inr(Math.abs(ch.diff))}`}
                  valueColor={ch.diff > 0 ? 'danger' : 'success'}
                  sub={ch.changePct == null
                    ? `${inr(ch.last)}, new this month`
                    : `${inr(ch.last)} vs usual ${inr(ch.usual)} (${ch.changePct > 0 ? '+' : ''}${Math.round(ch.changePct)}%)`}
                />
              ))}
            </div>
            <Faint>Compared with your average of the months before.</Faint>
          </Card>
        )}

        {/* Unusual spends */}
        <Card title="🔍 Unusual spends (last 30 days)">
          {m.unusual.length === 0 ? (
            <Muted>Nothing stood out against your history. ✅</Muted>
          ) : (
            <div className="space-y-0.5">
              {m.unusual.map(u => (
                <ListRow key={u.tx.id} label={`${u.tx.merchant} · ${shortDate(u.tx.date)}`} value={inr(u.tx.amount)} sub={u.reason} />
              ))}
            </div>
          )}
        </Card>

        {/* Repeating charges */}
        <Card title="🔁 Repeating monthly charges">
          {m.repeats.items.length === 0 ? (
            <Muted>No steady monthly charges found yet. They show up after 3+ months of history.</Muted>
          ) : (
            <>
              <Muted>
                {m.repeats.items.length} charge{m.repeats.items.length === 1 ? '' : 's'} ≈ {inr(m.repeats.monthlyTotal)}/month ({inr(m.repeats.monthlyTotal * 12)}/year). Cancel any you don&apos;t use.
              </Muted>
              <div className="space-y-0.5">
                {m.repeats.items.map(r => (
                  <ListRow
                    key={r.merchant + r.lastDate}
                    label={r.merchant}
                    value={`${inr(r.monthly)}/mo`}
                    valueColor={r.priceUp ? 'danger' : 'text'}
                    sub={r.priceUp && r.prevAmount != null ? `⬆️ Price went up from ${inr(r.prevAmount)}` : `Last paid ${shortDate(r.lastDate)} · ${r.count} times`}
                  />
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      {data.truncated && <Faint>Showing your most recent 5,000 transactions.</Faint>}
    </div>
  );
}
