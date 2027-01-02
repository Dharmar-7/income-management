'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cardCls, Chips, inputCls, labelCls, PageHeader } from '@/components/ui';
import { fundHistory, searchFunds } from '@/lib/fundData';
import {
  ETF_VS_INDEX, FUND_CATEGORIES, FUND_INPUTS, RISK_FREE_PCT,
  categoryFromScheme, evaluateFund, feeImpact, fmtNavDate, fmtRupeesShort, fmtSignedPct,
  holdingsOverlap, isIdcw, isPassive, navStats, parseNavHistory, parseNum, planFromName, statsToInputs,
  type FundCategory, type NavStats, type Rating, type SchemeHit,
} from '@income/core/fundEval';

// Fund Check: mutual funds and ETFs. Search a fund to pull its NAV history
// (returns, volatility, worst fall, rolling returns, auto-filled scorecard), or
// type the numbers in. Plus what fees cost you, a holdings overlap check and an
// ETF-vs-index-fund explainer. Educational only — never a buy/sell call.

type Tab = 'score' | 'fees' | 'overlap' | 'etf';
const TABS: { value: Tab; label: string }[] = [
  { value: 'score', label: '🧺 Scorecard' },
  { value: 'fees', label: '💸 What fees cost' },
  { value: 'overlap', label: '🔁 Overlap' },
  { value: 'etf', label: '⚖️ ETF or index fund?' },
];

const RATING_TEXT: Record<Rating, string> = {
  good: 'text-emerald-600 dark:text-emerald-400',
  ok: 'text-amber-600 dark:text-amber-400',
  weak: 'text-rose-600 dark:text-rose-400',
};
const RATING_BG: Record<Rating, string> = { good: 'bg-emerald-500', ok: 'bg-amber-500', weak: 'bg-rose-500' };
const RATING_BORDER: Record<Rating, string> = { good: 'border-emerald-500', ok: 'border-amber-500', weak: 'border-rose-500' };
const verdictRating = (v: 'Strong' | 'Mixed' | 'Weak'): Rating => (v === 'Strong' ? 'good' : v === 'Mixed' ? 'ok' : 'weak');
const pctRating = (pct: number): Rating => (pct >= 70 ? 'good' : pct >= 45 ? 'ok' : 'weak');
const unitText = (u: string) => (u === '%' ? '%' : u ? ` ${u}` : '');

// Debounce for the search box, so typing doesn't fire a request per key.
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const smallInput =
  'w-full min-w-0 border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg px-2.5 py-1.5 text-sm font-semibold text-right focus:outline-none focus:border-violet-400';

export default function FundCheckView() {
  const [tab, setTab] = useState<Tab>('score');
  const [category, setCategory] = useState<FundCategory>('flexi');
  const [plan, setPlan] = useState<'direct' | 'regular'>('direct');
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<SchemeHit | null>(null);

  const result = useMemo(() => evaluateFund(inputs, category, plan), [inputs, category, plan]);
  const setField = (key: string, text: string) => setInputs(prev => ({ ...prev, [key]: text }));

  // Filled from the NAV history when a fund is picked (the user can still edit).
  function applyFund(hit: SchemeHit, stats: NavStats | null, schemeCategory?: string) {
    setPicked(hit);
    const cat = categoryFromScheme(schemeCategory, hit.schemeName);
    if (cat) setCategory(cat);
    setPlan(planFromName(hit.schemeName));
    if (stats) setInputs(prev => ({ ...prev, ...statsToInputs(stats) }));
  }

  function reset() {
    setPicked(null);
    setInputs({});
  }

  return (
    <div>
      <PageHeader
        title="🧺 Fund Check"
        subtitle="Look up any Indian mutual fund or ETF to see how it has really behaved, then check what it costs and how it compares with its index. A guide to the numbers, not a buy/sell call."
      />

      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Fund Check sections">
        {TABS.map(t => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={`px-4 py-2 rounded-full text-sm font-semibold border transition-colors ${
              tab === t.value
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 border-transparent text-white shadow-sm'
                : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'score' && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
          <div className="space-y-4">
            <FundSearch picked={picked} onPick={applyFund} onClear={reset} />

            <div className={`${cardCls} p-5 space-y-4`}>
              <div>
                <span className={labelCls}>Category</span>
                <Chips<FundCategory>
                  options={FUND_CATEGORIES.map(c => ({ value: c.key, label: c.label }))}
                  value={category}
                  onChange={setCategory}
                />
              </div>
              <div>
                <span className={labelCls}>Plan</span>
                <Chips<'direct' | 'regular'>
                  options={[{ value: 'direct', label: 'Direct' }, { value: 'regular', label: 'Regular' }]}
                  value={plan}
                  onChange={setPlan}
                />
              </div>
            </div>

            <div className={`${cardCls} p-4`}>
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">The numbers</h2>
              <p className="text-xs text-gray-400 mb-2">Fill in what you have — from a fund above, the factsheet, or your MF app.</p>
              {FUND_INPUTS.filter(f => relevant(f.key, category)).map(f => (
                <div key={f.key} className="py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`fund-${f.key}`} className="flex-1 text-sm text-gray-900 dark:text-white">{f.label}</label>
                    <div className="flex items-center gap-1 w-32 shrink-0">
                      <input
                        id={`fund-${f.key}`}
                        className={smallInput}
                        value={inputs[f.key] ?? ''}
                        onChange={e => setField(f.key, e.target.value)}
                        inputMode="decimal"
                        placeholder="—"
                      />
                      <span className="w-9 text-xs text-gray-400">{f.unit}</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-400 mt-0.5">{f.help}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 lg:sticky lg:top-[calc(var(--nav-h)+1.5rem)]">
            {result.verdict ? (
              <>
                <div className={`${cardCls} p-5 flex items-center gap-5`} data-testid="fund-verdict">
                  <div className={`w-20 h-20 shrink-0 rounded-full border-[5px] flex flex-col items-center justify-center ${RATING_BORDER[verdictRating(result.verdict)]}`}>
                    <span className={`text-2xl font-extrabold leading-none ${RATING_TEXT[verdictRating(result.verdict)]}`}>{result.score}</span>
                    <span className="text-[11px] text-gray-400">/100</span>
                  </div>
                  <div className="flex-1">
                    <p className={`text-lg font-extrabold ${RATING_TEXT[verdictRating(result.verdict)]}`}>{result.verdict} on the numbers</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                      {picked ? `${shortName(picked.schemeName)} · ` : ''}based on {result.scoredCount} check{result.scoredCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {result.groups.filter(g => g.scored > 0).map(g => (
                    <div key={g.name} className={`${cardCls} p-4 space-y-2`}>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-gray-900 dark:text-white">{g.name}</span>
                        {g.pct != null && <span className="text-sm font-bold text-gray-500 dark:text-gray-400">{g.pct}%</span>}
                      </div>
                      {g.pct != null && (
                        <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                          <div className={`h-full rounded-full ${RATING_BG[pctRating(g.pct)]}`} style={{ width: `${g.pct}%` }} />
                        </div>
                      )}
                      {g.results.map(r => (
                        <div key={r.key} className="flex items-start gap-2 text-sm">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${RATING_BG[r.rating]}`} />
                          <div>
                            <span className="text-gray-900 dark:text-white">{r.label} </span>
                            <span className={`font-bold ${RATING_TEXT[r.rating]}`}>
                              {r.key.startsWith('excess') || r.key === 'trackDiff' ? fmtSignedPct(r.value) : `${r.value.toLocaleString('en-IN')}${unitText(r.unit)}`}
                            </span>
                            <p className="text-xs text-gray-500 dark:text-gray-400">{r.hint}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className={`${cardCls} p-8 text-center`}>
                <p className="text-sm text-gray-400">Search a fund, or fill in a few numbers, to see the check.</p>
              </div>
            )}

            {result.notes.length > 0 && (
              <div className="rounded-xl border border-indigo-100 dark:border-indigo-500/20 bg-indigo-50 dark:bg-indigo-500/10 p-3 space-y-1">
                {result.notes.map((n, i) => <p key={i} className="text-xs text-gray-600 dark:text-gray-300">• {n}</p>)}
              </div>
            )}

            <Disclaimer />
          </div>
        </div>
      )}

      {tab === 'fees' && <FeesPanel suggestedTer={parseNum(inputs.expense)} plan={plan} />}
      {tab === 'overlap' && <OverlapPanel />}
      {tab === 'etf' && <EtfPanel />}
    </div>
  );
}

// Inputs that mean something for this category (the rest are hidden, not just unscored).
function relevant(key: string, category: FundCategory): boolean {
  if (key === 'trackingError') return isPassive(category);
  if (key === 'premium') return category === 'etf';
  if ((key === 'ret5' || key === 'bench5') && isPassive(category)) return key === 'ret5';
  if (key === 'sharpe') return category !== 'debt' && category !== 'liquid';
  return true;
}

const shortName = (n: string) => n.replace(/\s*-\s*(Direct|Regular)\s+Plan\s*-?\s*/i, ' · $1 · ').replace(/\s+/g, ' ').trim();

function Disclaimer() {
  return (
    <p className="text-xs italic text-gray-400 leading-relaxed">
      Educational only — not investment advice. Past returns don’t predict future returns, and a “Strong” read isn’t a buy
      (nor “Weak” a sell). NAV data is from AMFI via mfapi.in. Check the latest factsheet before deciding.
    </p>
  );
}

// ─── Search + NAV history ───────────────────────────────────────────────────

function FundSearch({ picked, onPick, onClear }: {
  picked: SchemeHit | null;
  onPick: (hit: SchemeHit, stats: NavStats | null, schemeCategory?: string) => void;
  onClear: () => void;
}) {
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim(), 400);
  const search = useQuery({
    queryKey: ['fund-search', term],
    queryFn: () => searchFunds(term),
    enabled: term.length >= 3 && !picked,
    staleTime: 60 * 60 * 1000,
    placeholderData: undefined,
  });
  const history = useQuery({
    queryKey: ['fund-nav', picked?.schemeCode],
    queryFn: () => fundHistory(picked!.schemeCode),
    enabled: !!picked,
    staleTime: 60 * 60 * 1000,
    placeholderData: undefined,
  });
  const stats = useMemo(() => (history.data ? navStats(parseNavHistory(history.data.data)) : null), [history.data]);

  // Once the history lands, fill the scorecard (once per fund).
  const filledFor = useRef<number | null>(null);
  useEffect(() => {
    if (picked && history.data && filledFor.current !== picked.schemeCode) {
      filledFor.current = picked.schemeCode;
      onPick(picked, stats, history.data.meta?.scheme_category);
    }
  }, [picked, history.data, stats, onPick]);

  if (picked) {
    return (
      <div className={`${cardCls} p-5 space-y-4`}>
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{history.data?.meta?.fund_house ?? 'Fund'}</p>
            <p className="font-bold text-gray-900 dark:text-white" data-testid="picked-fund">{picked.schemeName}</p>
            {history.data?.meta?.scheme_category && <p className="text-xs text-gray-500 mt-0.5">{history.data.meta.scheme_category}</p>}
          </div>
          <button type="button" onClick={() => { onClear(); filledFor.current = null; setQ(''); }} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
            Change
          </button>
        </div>
        {isIdcw(picked.schemeName) && (
          <p className="text-xs rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-200 p-2">
            This is an IDCW (dividend) option: its NAV drops at every payout, so the returns below look lower than what
            investors actually got. Pick the Growth option of the same fund for a fair picture.
          </p>
        )}
        {history.isLoading && <p className="text-sm text-gray-400">Loading its NAV history…</p>}
        {history.isError && (
          <p className="text-sm text-rose-500">
            {(history.error as Error).message} <button type="button" className="underline" onClick={() => history.refetch()}>Try again</button>
          </p>
        )}
        {stats && <NavStatsBlock s={stats} />}
      </div>
    );
  }

  return (
    <div className={`${cardCls} p-5`}>
      <label htmlFor="fund-search" className={labelCls}>Find a fund or ETF (fills the numbers in for you)</label>
      <input
        id="fund-search"
        className={inputCls}
        placeholder="e.g. Parag Parikh Flexi Cap, Nifty 50 index, Nifty BeES"
        value={q}
        onChange={e => setQ(e.target.value)}
        autoComplete="off"
      />
      {term.length >= 3 && q.trim().length >= 3 && (
        <div className="mt-2 max-h-72 overflow-y-auto" aria-label="Fund results">
          {search.isFetching && !search.data && <p className="text-sm text-gray-400 py-2">Searching…</p>}
          {search.isError && <p className="text-sm text-rose-500 py-2">{(search.error as Error).message}</p>}
          {search.data && search.data.length === 0 && <p className="text-sm text-gray-400 py-2">No funds match “{term}”.</p>}
          {search.data?.map(h => (
            <button
              key={h.schemeCode}
              type="button"
              onClick={() => onPick(h, null)}
              className="w-full text-left rounded-lg px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-white/5 flex items-center gap-2"
            >
              <span className="flex-1 text-gray-800 dark:text-gray-200">{h.schemeName}</span>
              {planFromName(h.schemeName) === 'direct' && <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 rounded-full px-2 py-0.5">Direct</span>}
              {isIdcw(h.schemeName) && <span className="text-[10px] font-bold text-amber-700 bg-amber-50 dark:bg-amber-500/10 rounded-full px-2 py-0.5">IDCW</span>}
            </button>
          ))}
        </div>
      )}
      {q.trim().length > 0 && q.trim().length < 3 && <p className="text-xs text-gray-400 mt-2">Type at least 3 letters.</p>}
    </div>
  );
}

function NavStatsBlock({ s }: { s: NavStats }) {
  const r = s.returns;
  const periods: [string, number | null][] = [['1 yr', r['1y']], ['3 yr', r['3y']], ['5 yr', r['5y']], ['10 yr', r['10y']], ['Since start', r.sinceStart]];
  return (
    <div className="space-y-3" data-testid="nav-stats">
      <div className="grid grid-cols-5 gap-2 text-center">
        {periods.map(([label, v]) => (
          <div key={label} className="rounded-xl bg-gray-50 dark:bg-white/5 py-2">
            <p className={`text-sm font-extrabold ${v == null ? 'text-gray-300' : v >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{fmtSignedPct(v)}</p>
            <p className="text-[10px] text-gray-400">{label}</p>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-gray-400">Yearly (CAGR) returns for 3 years and more. NAV {s.latest.nav.toFixed(2)} on {fmtNavDate(s.latest.t)}, running since {fmtNavDate(s.inception.t)}.</p>
      <ul className="text-sm space-y-1.5 text-gray-700 dark:text-gray-300">
        {s.maxDrawdown && (
          <li>
            📉 <b>Worst fall:</b> {fmtSignedPct(s.maxDrawdown.pct)} ({fmtNavDate(s.maxDrawdown.peak)} → {fmtNavDate(s.maxDrawdown.trough)}),{' '}
            {s.maxDrawdown.recoveredOn ? `back to its old high by ${fmtNavDate(s.maxDrawdown.recoveredOn)}.` : 'not yet back to its old high.'}
          </li>
        )}
        {s.rolling3y && (
          <li>
            🔁 <b>Any 3 years in a row:</b> between {fmtSignedPct(s.rolling3y.min)} and {fmtSignedPct(s.rolling3y.max)} a year, typically{' '}
            {fmtSignedPct(s.rolling3y.median)}. Positive in {s.rolling3y.pctPositive}% of {s.rolling3y.count} periods; 10%+ in {s.rolling3y.pctAbove10}%.
          </li>
        )}
        {s.volatility != null && (
          <li>
            〰️ <b>Volatility:</b> {s.volatility.toFixed(1)}% a year
            {s.sharpe != null && <> · <b>Sharpe</b> {s.sharpe.toFixed(2)} (vs a {RISK_FREE_PCT}% risk-free rate)</>}
          </li>
        )}
      </ul>
    </div>
  );
}

// ─── What fees cost you ─────────────────────────────────────────────────────

function FeesPanel({ suggestedTer, plan }: { suggestedTer: number | null; plan: 'direct' | 'regular' }) {
  const [monthly, setMonthly] = useState('10000');
  const [lumpsum, setLumpsum] = useState('');
  const [years, setYears] = useState('20');
  const [gross, setGross] = useState('12');
  const [terA, setTerA] = useState(suggestedTer != null && plan === 'direct' ? String(suggestedTer) : '0.6');
  const [terB, setTerB] = useState(suggestedTer != null && plan === 'regular' ? String(suggestedTer) : '1.6');

  const r = feeImpact({
    monthly: parseNum(monthly) ?? 0, lumpsum: parseNum(lumpsum) ?? 0, years: parseNum(years) ?? 0,
    grossReturn: parseNum(gross) ?? 0, terA: parseNum(terA) ?? NaN, terB: parseNum(terB) ?? NaN,
  });

  const field = (id: string, label: string, value: string, set: (v: string) => void, unit: string) => (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      <div className="flex items-center gap-1.5">
        <input id={id} className={inputCls} value={value} onChange={e => set(e.target.value)} inputMode="decimal" />
        <span className="text-xs text-gray-400 w-10">{unit}</span>
      </div>
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2 items-start">
      <div className={`${cardCls} p-5 space-y-4`}>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          The expense ratio comes out of your money every year, good market or bad. Compare two funds — or the Direct and
          Regular plan of the same fund — to see what the gap adds up to.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('fee-monthly', 'Monthly SIP', monthly, setMonthly, '₹')}
          {field('fee-lump', 'One-time amount', lumpsum, setLumpsum, '₹')}
          {field('fee-years', 'For how long', years, setYears, 'years')}
          {field('fee-gross', 'Return before fees', gross, setGross, '% / yr')}
          {field('fee-a', 'Fee of fund A (e.g. Direct)', terA, setTerA, '%')}
          {field('fee-b', 'Fee of fund B (e.g. Regular)', terB, setTerB, '%')}
        </div>
        <p className="text-[11px] text-gray-400">“Return before fees” is an assumption for the comparison, not a forecast.</p>
      </div>

      <div className={`${cardCls} p-5`} data-testid="fee-result">
        {r ? (
          <div className="space-y-3">
            <p className="text-sm text-gray-500">You’d put in {fmtRupeesShort(r.invested)}.</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-3">
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">FUND A · {terA}%</p>
                <p className="text-xl font-extrabold text-gray-900 dark:text-white">{fmtRupeesShort(r.valueA)}</p>
              </div>
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 p-3">
                <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">FUND B · {terB}%</p>
                <p className="text-xl font-extrabold text-gray-900 dark:text-white">{fmtRupeesShort(r.valueB)}</p>
              </div>
            </div>
            <p className="text-base text-gray-900 dark:text-white">
              {Math.abs(r.difference) < 1
                ? 'Same fee, same result.'
                : <>The {r.difference > 0 ? 'higher fee of fund B' : 'higher fee of fund A'} costs you{' '}
                  <b className="text-rose-600">{fmtRupeesShort(Math.abs(r.difference))}</b> over {years} years
                  ({Math.abs(r.pctOfA).toFixed(0)}% of the final amount).</>}
            </p>
          </div>
        ) : (
          <p className="text-sm text-gray-400">Enter an amount, a period (up to 60 years) and two fees (0–5%).</p>
        )}
      </div>
    </div>
  );
}

// ─── Overlap ────────────────────────────────────────────────────────────────

function OverlapPanel() {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const r = useMemo(() => holdingsOverlap(a, b), [a, b]);
  const levelText = { low: 'Low overlap — these funds own mostly different companies.', moderate: 'Moderate overlap — some doubling up.', high: 'High overlap — these funds mostly own the same companies, so holding both adds little diversification.' };

  return (
    <div className="grid gap-6 lg:grid-cols-2 items-start">
      <div className={`${cardCls} p-5 space-y-3`}>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Paste each fund’s top holdings from its factsheet or app, one per line, with the % if you have it
          (e.g. <code>HDFC Bank 9.5</code>).
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ov-a" className={labelCls}>Fund A holdings</label>
            <textarea id="ov-a" rows={10} className={inputCls} value={a} onChange={e => setA(e.target.value)} placeholder={'HDFC Bank 9.5\nICICI Bank 7.8\nInfosys 6.1'} />
          </div>
          <div>
            <label htmlFor="ov-b" className={labelCls}>Fund B holdings</label>
            <textarea id="ov-b" rows={10} className={inputCls} value={b} onChange={e => setB(e.target.value)} placeholder={'ICICI Bank 8.2\nReliance 7.0\nHDFC Bank 6.4'} />
          </div>
        </div>
      </div>
      <div className={`${cardCls} p-5`} data-testid="overlap-result">
        {r ? (
          <div className="space-y-3">
            <p className={`text-3xl font-extrabold ${r.level === 'high' ? 'text-rose-600' : r.level === 'moderate' ? 'text-amber-600' : 'text-emerald-600'}`}>{r.pct}% overlap</p>
            <p className="text-sm text-gray-700 dark:text-gray-300">{levelText[r.level]}</p>
            <p className="text-xs text-gray-400">
              {r.method === 'weight'
                ? 'Adds up the smaller weight of each company both funds hold.'
                : `Counted by names (${r.common.length} shared of ${Math.min(r.countA, r.countB)}), since not every line had a %.`}
            </p>
            {r.common.length > 0 && (
              <ul className="text-sm divide-y divide-gray-100 dark:divide-white/5">
                {r.common.map(c => (
                  <li key={c.name} className="py-1.5 flex justify-between gap-3">
                    <span className="text-gray-800 dark:text-gray-200">{c.name}</span>
                    {c.a != null && c.b != null && <span className="text-gray-500">{c.a}% · {c.b}%</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-sm text-gray-400">Paste holdings for both funds to see how much they overlap.</p>
        )}
      </div>
    </div>
  );
}

// ─── ETF or index fund? ─────────────────────────────────────────────────────

function EtfPanel() {
  return (
    <div className={`${cardCls} p-5 overflow-x-auto`}>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
        Both simply copy an index (like the Nifty 50). The difference is how you buy them and what that costs.
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
            <th className="py-2 pr-4" />
            <th className="py-2 pr-4">ETF</th>
            <th className="py-2">Index fund</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-white/5 align-top">
          {ETF_VS_INDEX.map(row => (
            <tr key={row.topic}>
              <th className="py-2.5 pr-4 text-left font-semibold text-gray-900 dark:text-white whitespace-nowrap">{row.topic}</th>
              <td className="py-2.5 pr-4 text-gray-700 dark:text-gray-300">{row.etf}</td>
              <td className="py-2.5 text-gray-700 dark:text-gray-300">{row.index}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-400 mt-4">Use the Scorecard on either to compare cost and tracking, and “What fees cost” to see the gap over time.</p>
    </div>
  );
}
