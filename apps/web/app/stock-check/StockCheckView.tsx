'use client';

import { useMemo, useState } from 'react';
import { cardCls, Chips, inputCls, labelCls, PageHeader } from '@/components/ui';
import {
  METRICS, SECTORS, evaluateStock,
  type Sector, type Rating, type MetricCategory,
} from '@income/core/stockEval';

// Web version of the phone's Stock Check: a fundamentals health check from the
// numbers you type in. Runs entirely in the browser (rules of thumb, sector-
// aware), describes the company today, never a buy/sell call or a forecast.

const CATEGORY_ORDER: MetricCategory[] = ['Valuation', 'Profitability', 'Financial health', 'Growth'];

const RATING_TEXT: Record<Rating, string> = {
  good: 'text-emerald-600 dark:text-emerald-400',
  ok: 'text-amber-600 dark:text-amber-400',
  weak: 'text-rose-600 dark:text-rose-400',
};
const RATING_BG: Record<Rating, string> = { good: 'bg-emerald-500', ok: 'bg-amber-500', weak: 'bg-rose-500' };
const RATING_BORDER: Record<Rating, string> = {
  good: 'border-emerald-500', ok: 'border-amber-500', weak: 'border-rose-500',
};

const toneText = (t: Rating | 'neutral') => (t === 'neutral' ? 'text-gray-500 dark:text-gray-400' : RATING_TEXT[t]);
const toneBg = (t: Rating | 'neutral') => (t === 'neutral' ? 'bg-gray-400' : RATING_BG[t]);
const verdictRating = (v: 'Strong' | 'Mixed' | 'Weak'): Rating => (v === 'Strong' ? 'good' : v === 'Mixed' ? 'ok' : 'weak');
const pctRating = (pct: number): Rating => (pct >= 70 ? 'good' : pct >= 45 ? 'ok' : 'weak');
const unitLabel = (u: string) => (u === 'x' ? '×' : u);

export default function StockCheckView() {
  const [name, setName] = useState('');
  const [sector, setSector] = useState<Sector>('general');
  const [inputs, setInputs] = useState<Record<string, string>>({});

  const result = useMemo(() => evaluateStock(inputs, sector), [inputs, sector]);
  const hasResult = result.scoredCount > 0;

  function setField(key: string, text: string) {
    setInputs(prev => ({ ...prev, [key]: text }));
  }

  return (
    <div>
      <PageHeader
        title="📈 Stock Check"
        subtitle="A health check on a stock’s fundamentals. Enter whatever numbers you have — it rates each and gives an overall read. It’s a guide to the numbers, not a buy/sell call."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        {/* ── Inputs ── */}
        <div className="space-y-4">
          <div className={`${cardCls} p-5 space-y-4`}>
            <input
              className={inputCls}
              placeholder="Stock name (optional)"
              aria-label="Stock name (optional)"
              value={name}
              onChange={e => setName(e.target.value)}
            />
            {/* Sector — thresholds adapt so a bank's debt or an IT firm's P/E is judged fairly */}
            <div>
              <span className={labelCls}>Sector</span>
              <Chips<Sector>
                options={SECTORS.map(s => ({ value: s.key, label: s.label }))}
                value={sector}
                onChange={setSector}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {CATEGORY_ORDER.map(cat => (
              <div key={cat} className={`${cardCls} p-4`}>
                <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">{cat}</h2>
                {METRICS.filter(m => m.category === cat).map(m => (
                  <div key={m.key} className="flex items-center justify-between gap-2 py-1.5">
                    <label htmlFor={`metric-${m.key}`} className="flex-1 text-sm text-gray-900 dark:text-white">{m.label}</label>
                    <div className="flex items-center gap-1 w-28 shrink-0">
                      <input
                        id={`metric-${m.key}`}
                        className="w-full min-w-0 border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg px-2.5 py-1.5 text-sm font-semibold text-right focus:outline-none focus:border-violet-400"
                        value={inputs[m.key] ?? ''}
                        onChange={e => setField(m.key, e.target.value)}
                        inputMode="decimal"
                        placeholder="—"
                      />
                      <span className="w-4 text-sm text-gray-400">{unitLabel(m.unit)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* ── Result ── */}
        <div className="space-y-4 lg:sticky lg:top-[calc(var(--nav-h)+1.5rem)]">
          {hasResult && result.verdict ? (
            <>
              <div className={`${cardCls} p-5 flex items-center gap-5`}>
                <div className={`w-20 h-20 shrink-0 rounded-full border-[5px] flex flex-col items-center justify-center ${RATING_BORDER[verdictRating(result.verdict)]}`}>
                  <span className={`text-2xl font-extrabold leading-none ${RATING_TEXT[verdictRating(result.verdict)]}`}>{result.score}</span>
                  <span className="text-[11px] text-gray-400">/100</span>
                </div>
                <div className="flex-1">
                  <p className={`text-lg font-extrabold ${RATING_TEXT[verdictRating(result.verdict)]}`}>{result.verdict} fundamentals</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                    {name.trim() ? `${name.trim()} · ` : ''}based on {result.scoredCount} metric{result.scoredCount === 1 ? '' : 's'} you entered
                  </p>
                </div>
              </div>

              {/* Growth + value — "is it growing, and is that growth worth the price?" */}
              {(result.growth || result.value) && (
                <div className={`${cardCls} p-5 space-y-4`}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {result.growth && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold tracking-wider text-gray-500 dark:text-gray-400">{result.growth.emoji}  GROWTH PROFILE</p>
                        <p className={`text-xl font-extrabold ${toneText(result.growth.tone)}`}>{result.growth.label}</p>
                        {result.growth.parts.length > 0 && (
                          <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">{result.growth.parts.join('   ·   ')}</p>
                        )}
                        {result.growth.quality ? <p className="text-sm text-gray-500 dark:text-gray-400">{result.growth.quality}</p> : null}
                      </div>
                    )}
                    {result.value && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold tracking-wider text-gray-500 dark:text-gray-400">💰  PRICED FOR GROWTH?</p>
                        <p className={`text-xl font-extrabold ${toneText(result.value.tone)}`}>{result.value.label}</p>
                        {result.value.peg != null && (
                          <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                            <div className={`h-full rounded-full ${toneBg(result.value.tone)}`} style={{ width: `${result.value.fillPct}%` }} />
                          </div>
                        )}
                        <p className="text-sm text-gray-500 dark:text-gray-400">{result.value.note}</p>
                      </div>
                    )}
                  </div>
                  <p className="text-xs italic text-gray-400">Describes the company today — not a forecast of the share price.</p>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                {result.categories.filter(cat => cat.scored > 0).map(cat => (
                  <div key={cat.name} className={`${cardCls} p-4 space-y-2`}>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-gray-900 dark:text-white">{cat.name}</span>
                      {cat.pct != null && <span className="text-sm font-bold text-gray-500 dark:text-gray-400">{cat.pct}%</span>}
                    </div>
                    {cat.pct != null && (
                      <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                        <div className={`h-full rounded-full ${RATING_BG[pctRating(cat.pct)]}`} style={{ width: `${cat.pct}%` }} />
                      </div>
                    )}
                    {cat.results.map(r => (
                      <div key={r.key} className="flex items-start gap-2 text-sm">
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${RATING_BG[r.rating]}`} />
                        <div>
                          <span className="text-gray-900 dark:text-white">{r.label} </span>
                          <span className={`font-bold ${RATING_TEXT[r.rating]}`}>{r.value}{unitLabel(r.unit)}</span>
                          <p className="text-xs text-gray-500 dark:text-gray-400">{r.hint}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {result.naNotes.length > 0 && (
                <div className="rounded-xl border border-indigo-100 dark:border-indigo-500/20 bg-indigo-50 dark:bg-indigo-500/10 p-3 space-y-1">
                  {result.naNotes.map((note, i) => (
                    <p key={i} className="text-xs text-gray-600 dark:text-gray-300">• {note}</p>
                  ))}
                </div>
              )}

              <p className="text-xs italic text-gray-400 leading-relaxed">
                Educational only — not investment advice. Ratios are rules of thumb and must be read in context
                (sector, cycle, quality of earnings). A “Strong” read isn’t a buy, and a “Weak” one isn’t a sell.
                Always do your own research.
              </p>
            </>
          ) : (
            <div className={`${cardCls} p-8 text-center`}>
              <p className="text-sm text-gray-400">Fill in a few numbers to see the health check.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
