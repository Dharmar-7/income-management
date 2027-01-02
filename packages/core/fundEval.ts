// ─────────────────────────────────────────────────────────────────────────────
// Fund Check — a rules-of-thumb scorecard for Indian mutual funds and ETFs, the
// sibling of Stock Check. NOT buy/sell advice and never a forecast: it describes
// what a fund costs, how it has behaved, and how it compares with its benchmark.
//
// Pure and on-device. Four parts:
//   1. evaluateFund()    — rate the numbers you typed (or auto-filled) by category
//   2. navStats()        — returns / volatility / drawdown / rolling returns from
//                          a fund's NAV history (AMFI data via mfapi.in; the apps
//                          fetch it, this file only does the maths)
//   3. feeImpact()       — what a higher expense ratio costs over the years
//   4. holdingsOverlap() — how much two funds own the same companies
// ─────────────────────────────────────────────────────────────────────────────

export type FundCategory =
  | 'index' | 'etf' | 'large' | 'flexi' | 'mid' | 'small' | 'elss' | 'hybrid' | 'debt' | 'liquid' | 'intl';

export const FUND_CATEGORIES: { key: FundCategory; label: string }[] = [
  { key: 'index', label: 'Index fund' },
  { key: 'etf', label: 'ETF' },
  { key: 'large', label: 'Large cap' },
  { key: 'flexi', label: 'Flexi / Multi cap' },
  { key: 'mid', label: 'Mid cap' },
  { key: 'small', label: 'Small cap' },
  { key: 'elss', label: 'ELSS (tax saver)' },
  { key: 'hybrid', label: 'Hybrid' },
  { key: 'debt', label: 'Debt' },
  { key: 'liquid', label: 'Liquid / Overnight' },
  { key: 'intl', label: 'International' },
];

/** Index funds and ETFs try to copy an index, so they're judged on cost and tracking, not "beating" it. */
export const isPassive = (c: FundCategory) => c === 'index' || c === 'etf';

export type Rating = 'good' | 'ok' | 'weak';
export type FundMetricGroup = 'Cost' | 'Performance' | 'Risk' | 'Tracking' | 'Size & track record';

interface Band { good: number; ok: number }
interface FundMetricDef {
  key: string;
  label: string;
  group: FundMetricGroup;
  unit: string;              // '%', '₹ Cr', 'yrs', ''
  dir: 'low' | 'high';       // 'low' = a smaller number is better
  base: Band;
  byCat?: Partial<Record<FundCategory, Band | 'na'>>;
  abs?: boolean;             // rate the size of the number, ignoring its sign
  help: string;              // where to find it / what it means (shown under the input)
  hints: { good: string; ok: string; weak: string };
}

const EQUITY_ONLY: Partial<Record<FundCategory, 'na'>> = { debt: 'na', liquid: 'na' };
const ACTIVE_ONLY: Partial<Record<FundCategory, 'na'>> = { index: 'na', etf: 'na' };
const PASSIVE_ONLY: Partial<Record<FundCategory, 'na'>> = {
  large: 'na', flexi: 'na', mid: 'na', small: 'na', elss: 'na', hybrid: 'na', debt: 'na', liquid: 'na', intl: 'na',
};

// Inputs the form collects. Returns are annualised (CAGR) %; the two benchmark
// fields are only used to work out "vs benchmark" (they aren't rated alone).
export const FUND_INPUTS = [
  { key: 'expense', label: 'Expense ratio (TER)', unit: '%', help: 'Yearly cost, on the factsheet or app. Direct plans are cheaper.' },
  { key: 'ret3', label: '3-year return (CAGR)', unit: '%', help: 'Annualised. Auto-filled from the NAV history.' },
  { key: 'bench3', label: 'Benchmark 3-year return', unit: '%', help: 'The index the fund compares itself to (factsheet).' },
  { key: 'ret5', label: '5-year return (CAGR)', unit: '%', help: 'Annualised. Auto-filled from the NAV history.' },
  { key: 'bench5', label: 'Benchmark 5-year return', unit: '%', help: 'Same benchmark, 5 years.' },
  { key: 'stdDev', label: 'Volatility (std. deviation)', unit: '%', help: 'How bumpy the ride is. Auto-filled (3 years).' },
  { key: 'sharpe', label: 'Sharpe ratio', unit: '', help: 'Return earned per unit of risk. Auto-filled.' },
  { key: 'trackingError', label: 'Tracking error', unit: '%', help: 'Index funds/ETFs: how closely it follows the index.' },
  { key: 'premium', label: 'Premium / discount to NAV', unit: '%', help: 'ETFs: market price vs real value (iNAV).' },
  { key: 'aum', label: 'Fund size (AUM)', unit: '₹ Cr', help: 'Total money in the fund, in crores.' },
  { key: 'age', label: 'Fund age', unit: 'yrs', help: 'Years since launch. Auto-filled.' },
] as const;

export const FUND_METRICS: FundMetricDef[] = [
  // ── Cost ── the one thing you know for certain in advance
  {
    key: 'expense', label: 'Expense ratio', group: 'Cost', unit: '%', dir: 'low',
    base: { good: 0.8, ok: 1.4 },
    byCat: {
      index: { good: 0.2, ok: 0.5 }, etf: { good: 0.15, ok: 0.4 }, large: { good: 0.8, ok: 1.3 },
      mid: { good: 0.8, ok: 1.5 }, small: { good: 0.8, ok: 1.6 }, elss: { good: 0.8, ok: 1.5 },
      debt: { good: 0.4, ok: 0.8 }, liquid: { good: 0.2, ok: 0.4 }, intl: { good: 0.6, ok: 1.2 },
    },
    help: '', hints: { good: 'low cost for its category', ok: 'average cost for its category', weak: 'expensive — eats into returns every year' },
  },
  // ── Performance ── active funds must beat their benchmark to earn their fee
  {
    key: 'excess3', label: '3-year return vs benchmark', group: 'Performance', unit: '%', dir: 'high',
    base: { good: 1, ok: -1 }, byCat: ACTIVE_ONLY,
    help: '', hints: { good: 'has beaten its benchmark', ok: 'roughly matched its benchmark', weak: 'has lagged its benchmark' },
  },
  {
    key: 'excess5', label: '5-year return vs benchmark', group: 'Performance', unit: '%', dir: 'high',
    base: { good: 1, ok: -1 }, byCat: ACTIVE_ONLY,
    help: '', hints: { good: 'beaten its benchmark over 5 years', ok: 'about matched it over 5 years', weak: 'lagged its benchmark over 5 years' },
  },
  // ── Tracking ── passive funds should hug their index (the gap ≈ their cost)
  {
    key: 'trackDiff', label: 'Gap to index (3 years)', group: 'Tracking', unit: '%', dir: 'low', abs: true,
    base: { good: 0.5, ok: 1 }, byCat: PASSIVE_ONLY,
    help: '', hints: { good: 'follows its index closely', ok: 'follows its index reasonably', weak: 'drifts from its index' },
  },
  {
    key: 'trackingError', label: 'Tracking error', group: 'Tracking', unit: '%', dir: 'low',
    base: { good: 0.1, ok: 0.3 }, byCat: PASSIVE_ONLY,
    help: '', hints: { good: 'very tight tracking', ok: 'acceptable tracking', weak: 'loose tracking' },
  },
  {
    key: 'premium', label: 'Premium / discount to NAV', group: 'Tracking', unit: '%', dir: 'low', abs: true,
    base: { good: 0.25, ok: 0.75 },
    byCat: { ...PASSIVE_ONLY, index: 'na' },
    help: '', hints: { good: 'trades close to its real value', ok: 'small gap to its real value', weak: 'trades far from its real value — check volume' },
  },
  // ── Risk ──
  {
    key: 'stdDev', label: 'Volatility', group: 'Risk', unit: '%', dir: 'low',
    base: { good: 15, ok: 18 },
    byCat: {
      large: { good: 14, ok: 17 }, index: { good: 15, ok: 18 }, etf: { good: 15, ok: 18 },
      mid: { good: 17, ok: 21 }, small: { good: 19, ok: 24 }, hybrid: { good: 9, ok: 12 },
      debt: { good: 2, ok: 4 }, liquid: { good: 0.6, ok: 1.2 }, intl: { good: 17, ok: 21 },
    },
    help: '', hints: { good: 'a calmer ride than most of its category', ok: 'typical swings for its category', weak: 'bumpier than most of its category' },
  },
  {
    key: 'sharpe', label: 'Sharpe ratio', group: 'Risk', unit: '', dir: 'high',
    base: { good: 1, ok: 0.5 }, byCat: EQUITY_ONLY,
    help: '', hints: { good: 'well rewarded for the risk taken', ok: 'fairly rewarded for the risk', weak: 'poorly rewarded for the risk' },
  },
  // ── Size & track record ──
  {
    key: 'aum', label: 'Fund size', group: 'Size & track record', unit: '₹ Cr', dir: 'high',
    base: { good: 1000, ok: 250 },
    byCat: { debt: { good: 1000, ok: 300 }, liquid: { good: 2000, ok: 500 } },
    help: '', hints: { good: 'large, well-established fund', ok: 'mid-sized fund', weak: 'small fund — costs and closures are likelier' },
  },
  {
    key: 'age', label: 'Fund age', group: 'Size & track record', unit: 'yrs', dir: 'high',
    base: { good: 5, ok: 3 },
    help: '', hints: { good: 'long track record across market cycles', ok: 'some track record', weak: 'too new to judge' },
  },
];

export interface FundMetricResult {
  key: string; label: string; group: FundMetricGroup;
  value: number; unit: string; rating: Rating; hint: string;
}
export interface FundGroupResult { name: FundMetricGroup; scored: number; pct: number | null; results: FundMetricResult[] }
export interface FundEvaluation {
  score: number | null;
  verdict: 'Strong' | 'Mixed' | 'Weak' | null;
  scoredCount: number;
  groups: FundGroupResult[];
  notes: string[];
}

const GROUPS: FundMetricGroup[] = ['Cost', 'Performance', 'Tracking', 'Risk', 'Size & track record'];
const points = (r: Rating) => (r === 'good' ? 2 : r === 'ok' ? 1 : 0);

export function parseNum(raw: string | undefined | null): number | null {
  if (raw == null) return null;
  const cleaned = String(raw).replace(/[,₹%\s]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const v = Number(cleaned);
  return Number.isFinite(v) ? v : null;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

function rate(m: FundMetricDef, value: number, band: Band): Rating {
  const v = m.abs ? Math.abs(value) : value;
  if (m.dir === 'low') return v <= band.good ? 'good' : v <= band.ok ? 'ok' : 'weak';
  return v >= band.good ? 'good' : v >= band.ok ? 'ok' : 'weak';
}

/**
 * Pure. `inputs` maps FUND_INPUTS keys → raw form strings. Benchmark fields turn
 * into "vs benchmark" (active) or "gap to index" (passive). Only what's filled
 * in is scored; metrics that don't apply to the category are skipped.
 */
export function evaluateFund(
  inputs: Record<string, string>,
  category: FundCategory,
  plan: 'direct' | 'regular' = 'direct',
): FundEvaluation {
  const v = (k: string) => parseNum(inputs[k]);
  const derived: Record<string, number | null> = {
    expense: v('expense'), stdDev: v('stdDev'), sharpe: v('sharpe'), trackingError: v('trackingError'),
    premium: v('premium'), aum: v('aum'), age: v('age'),
  };
  const r3 = v('ret3'), b3 = v('bench3'), r5 = v('ret5'), b5 = v('bench5');
  if (r3 != null && b3 != null) {
    if (isPassive(category)) derived.trackDiff = round2(r3 - b3);
    else derived.excess3 = round2(r3 - b3);
  }
  if (r5 != null && b5 != null && !isPassive(category)) derived.excess5 = round2(r5 - b5);

  const byGroup = new Map<FundMetricGroup, FundMetricResult[]>(GROUPS.map(g => [g, []]));
  const notes: string[] = [];
  let pts = 0;
  let scored = 0;

  for (const m of FUND_METRICS) {
    const value = derived[m.key];
    if (value == null) continue;
    const band = m.byCat?.[category] ?? m.base;
    if (band === 'na') continue; // quietly skip: e.g. ETF premium on an active fund
    const rating = rate(m, value, band);
    const hint = rating === 'good' ? m.hints.good : rating === 'ok' ? m.hints.ok : m.hints.weak;
    byGroup.get(m.group)!.push({ key: m.key, label: m.label, group: m.group, value, unit: m.unit, rating, hint });
    pts += points(rating);
    scored += 1;
  }

  if ((r3 != null) !== (b3 != null) || (r5 != null && b5 == null && !isPassive(category))) {
    notes.push('Add the benchmark’s return for the same period to see how the fund compares with its index.');
  }
  if (plan === 'regular') {
    notes.push('Regular plans pay a distributor commission inside the expense ratio, usually 0.5–1% a year more than the Direct plan of the same fund. See “What fees cost you” below.');
  }
  if (isPassive(category) && derived.trackDiff != null && derived.trackDiff > 0.5) {
    notes.push('A passive fund beating its index by a lot is unusual — check the fund and the benchmark are for the same index and period.');
  }
  if (category === 'small' && derived.aum != null && derived.aum > 30000) {
    notes.push('Very large small-cap funds can find it harder to buy and sell small companies; some pause fresh lump-sum investments.');
  }

  const groups: FundGroupResult[] = GROUPS.map(name => {
    const results = byGroup.get(name)!;
    const p = results.reduce((s, r) => s + points(r.rating), 0);
    return { name, scored: results.length, pct: results.length ? Math.round((100 * p) / (2 * results.length)) : null, results };
  });
  const score = scored ? Math.round((100 * pts) / (2 * scored)) : null;
  const verdict = score == null ? null : score >= 70 ? 'Strong' : score >= 45 ? 'Mixed' : 'Weak';
  return { score, verdict, scoredCount: scored, groups, notes };
}

// ─── 2. NAV history maths ────────────────────────────────────────────────────

export interface NavPoint { t: number; nav: number } // t = ms since epoch (UTC midnight)

/** AMFI/mfapi rows ({ date: 'dd-mm-yyyy', nav: '123.45' }) → ascending, de-duplicated points. Bad rows dropped. */
export function parseNavHistory(rows: { date: string; nav: string | number }[] | null | undefined): NavPoint[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<number>();
  const out: NavPoint[] = [];
  for (const r of rows) {
    const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(r?.date ?? ''));
    const nav = typeof r?.nav === 'number' ? r.nav : parseFloat(String(r?.nav ?? ''));
    if (!m || !Number.isFinite(nav) || nav <= 0) continue;
    const t = Date.UTC(+m[3], +m[2] - 1, +m[1]);
    if (Number.isNaN(t) || seen.has(t)) continue;
    seen.add(t);
    out.push({ t, nav });
  }
  return out.sort((a, b) => a.t - b.t);
}

const DAY = 86_400_000;
const YEAR = 365.25 * DAY;

/** Latest point on or before `t` (binary search on ascending points). */
function navAtOrBefore(pts: NavPoint[], t: number): NavPoint | null {
  let lo = 0, hi = pts.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans >= 0 ? pts[ans] : null;
}

function cagr(from: NavPoint, to: NavPoint): number {
  const yrs = (to.t - from.t) / YEAR;
  return yrs > 0 ? (Math.pow(to.nav / from.nav, 1 / yrs) - 1) * 100 : 0;
}

/** Annualised return over the last `years`, or null when the fund is younger than that. */
export function trailingReturn(pts: NavPoint[], years: number): number | null {
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1];
  const start = last.t - years * YEAR;
  if (pts[0].t > start + 7 * DAY) return null; // not enough history (a week's grace for holidays)
  const from = navAtOrBefore(pts, start) ?? pts[0];
  // Under a year, show the plain (not annualised) change.
  if (years < 1) return ((last.nav / from.nav) - 1) * 100;
  return cagr(from, last);
}

/** Month-end NAVs (the last available point in each calendar month). */
function monthEnds(pts: NavPoint[]): NavPoint[] {
  const out: NavPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    const d = new Date(pts[i].t), n = pts[i + 1] ? new Date(pts[i + 1].t) : null;
    if (!n || n.getUTCMonth() !== d.getUTCMonth() || n.getUTCFullYear() !== d.getUTCFullYear()) out.push(pts[i]);
  }
  return out;
}

export interface NavStats {
  latest: NavPoint;
  inception: NavPoint;
  ageYears: number;
  returns: { '1y': number | null; '3y': number | null; '5y': number | null; '10y': number | null; sinceStart: number | null };
  /** Annualised std. deviation of monthly returns over the last 3 years (or all history if shorter, min 12 months). */
  volatility: number | null;
  /** (3y return − risk-free) ÷ volatility. */
  sharpe: number | null;
  maxDrawdown: { pct: number; peak: number; trough: number; recoveredOn: number | null } | null;
  /** Every 3-year window, stepped monthly. */
  rolling3y: { count: number; min: number; median: number; max: number; pctPositive: number; pctAbove10: number } | null;
}

export const RISK_FREE_PCT = 6.5; // rough Indian T-bill yield, stated wherever Sharpe is shown

export function navStats(pts: NavPoint[]): NavStats | null {
  if (pts.length < 2) return null;
  const latest = pts[pts.length - 1];
  const inception = pts[0];
  const ageYears = (latest.t - inception.t) / YEAR;

  const r3 = trailingReturn(pts, 3);
  const returns = {
    '1y': trailingReturn(pts, 1),
    '3y': r3,
    '5y': trailingReturn(pts, 5),
    '10y': trailingReturn(pts, 10),
    sinceStart: ageYears >= 1 ? cagr(inception, latest) : null,
  };

  // Volatility from monthly returns over the last 3 years.
  const me = monthEnds(pts.filter(p => p.t >= latest.t - 3 * YEAR - 31 * DAY));
  let volatility: number | null = null;
  if (me.length >= 13) {
    const rets = me.slice(1).map((p, i) => p.nav / me[i].nav - 1);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
    volatility = Math.sqrt(variance) * Math.sqrt(12) * 100;
  }
  const sharpeBase = r3 ?? (ageYears >= 1 ? returns['1y'] : null);
  const sharpe = volatility && volatility > 0 && sharpeBase != null ? (sharpeBase - RISK_FREE_PCT) / volatility : null;

  // Worst fall from a previous high, and when (if) it got back.
  let peak = pts[0], maxDd = 0, ddPeak = pts[0], ddTrough = pts[0];
  for (const p of pts) {
    if (p.nav > peak.nav) peak = p;
    const dd = p.nav / peak.nav - 1;
    if (dd < maxDd) { maxDd = dd; ddPeak = peak; ddTrough = p; }
  }
  let maxDrawdown: NavStats['maxDrawdown'] = null;
  if (maxDd < 0) {
    const rec = pts.find(p => p.t > ddTrough.t && p.nav >= ddPeak.nav);
    maxDrawdown = { pct: maxDd * 100, peak: ddPeak.t, trough: ddTrough.t, recoveredOn: rec ? rec.t : null };
  }

  // Rolling 3-year CAGR, one window per month-end.
  const allMe = monthEnds(pts);
  const rolls: number[] = [];
  for (const end of allMe) {
    const startT = end.t - 3 * YEAR;
    if (startT < inception.t - 7 * DAY) continue;
    const from = navAtOrBefore(pts, startT) ?? inception;
    rolls.push(cagr(from, end));
  }
  let rolling3y: NavStats['rolling3y'] = null;
  if (rolls.length >= 6) {
    const s = [...rolls].sort((a, b) => a - b);
    const mid = s.length >> 1;
    rolling3y = {
      count: s.length,
      min: s[0],
      max: s[s.length - 1],
      median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2,
      pctPositive: Math.round((100 * s.filter(x => x > 0).length) / s.length),
      pctAbove10: Math.round((100 * s.filter(x => x >= 10).length) / s.length),
    };
  }

  return { latest, inception, ageYears, returns, volatility, sharpe, maxDrawdown, rolling3y };
}

/** Numbers from the NAV history, as form strings, to fill the scorecard. Only what's known. */
export function statsToInputs(s: NavStats): Record<string, string> {
  const out: Record<string, string> = {};
  if (s.returns['3y'] != null) out.ret3 = String(round1(s.returns['3y']));
  if (s.returns['5y'] != null) out.ret5 = String(round1(s.returns['5y']));
  if (s.volatility != null) out.stdDev = String(round1(s.volatility));
  if (s.sharpe != null) out.sharpe = String(round2(s.sharpe));
  out.age = String(round1(s.ageYears));
  return out;
}

// ─── Scheme details from AMFI names/categories ───────────────────────────────

/** AMFI scheme_category (e.g. 'Equity Scheme - Flexi Cap Fund') → our category. */
export function categoryFromScheme(schemeCategory: string | null | undefined, schemeName = ''): FundCategory | null {
  const c = `${schemeCategory ?? ''} ${schemeName}`.toLowerCase();
  if (/\betfs?\b|exchange traded/.test(c)) return 'etf';
  if (/index fund|index scheme|\bindex\b/.test(c)) return 'index';
  if (/elss|tax saver|tax saving/.test(c)) return 'elss';
  if (/overseas|international|global|nasdaq|s&p 500|us equity/.test(c)) return 'intl';
  if (/small cap/.test(c)) return 'small';
  if (/mid cap|midcap/.test(c) && !/large & mid|large and mid/.test(c)) return 'mid';
  if (/large cap|largecap|bluechip/.test(c) && !/large & mid|large and mid/.test(c)) return 'large';
  if (/liquid|overnight|money market/.test(c)) return 'liquid';
  if (/hybrid|balanced|arbitrage|asset allocation|equity savings/.test(c)) return 'hybrid';
  if (/debt|gilt|bond|duration|credit risk|banking and psu|corporate|floater|income/.test(c)) return 'debt';
  if (/flexi|multi cap|multicap|focused|value|contra|dividend yield|large & mid|large and mid|equity scheme/.test(c)) return 'flexi';
  return null;
}

export const planFromName = (name: string): 'direct' | 'regular' => (/\bdirect\b/i.test(name) ? 'direct' : 'regular');

/** IDCW/dividend NAVs drop at every payout, so NAV-based returns understate the real return. */
export const isIdcw = (name: string) => /\bidcw\b|dividend|payout|reinvest/i.test(name) && !/\bgrowth\b/i.test(name);

// ─── 3. What fees cost you ───────────────────────────────────────────────────

export interface FeeImpactInput {
  monthly: number;     // SIP per month (₹), may be 0
  lumpsum: number;     // one-time (₹), may be 0
  years: number;
  grossReturn: number; // % a year before costs
  terA: number;        // % a year, e.g. Direct
  terB: number;        // % a year, e.g. Regular
}
export interface FeeImpactResult {
  invested: number;
  valueA: number;
  valueB: number;
  difference: number;   // valueA − valueB (positive when A is cheaper)
  pctOfA: number;       // difference as % of valueA
}

function growth(monthly: number, lumpsum: number, years: number, annualPct: number): number {
  const months = Math.round(years * 12);
  const i = Math.pow(1 + annualPct / 100, 1 / 12) - 1;
  const lump = lumpsum * Math.pow(1 + i, months);
  // SIP paid at the start of each month.
  const sip = i === 0 ? monthly * months : monthly * ((Math.pow(1 + i, months) - 1) / i) * (1 + i);
  return lump + sip;
}

export function feeImpact(p: FeeImpactInput): FeeImpactResult | null {
  const { monthly, lumpsum, years, grossReturn, terA, terB } = p;
  if (![monthly, lumpsum, years, grossReturn, terA, terB].every(Number.isFinite)) return null;
  if (years <= 0 || years > 60 || (monthly <= 0 && lumpsum <= 0) || monthly < 0 || lumpsum < 0) return null;
  if (terA < 0 || terB < 0 || terA > 5 || terB > 5) return null;
  const valueA = growth(monthly, lumpsum, years, grossReturn - terA);
  const valueB = growth(monthly, lumpsum, years, grossReturn - terB);
  const invested = lumpsum + monthly * Math.round(years * 12);
  const difference = valueA - valueB;
  return { invested, valueA, valueB, difference, pctOfA: valueA > 0 ? (100 * difference) / valueA : 0 };
}

// ─── 4. Portfolio overlap ────────────────────────────────────────────────────

export interface Holding { name: string; key: string; weight: number | null }

/** Company names differ in small ways across factsheets ("HDFC Bank Ltd." vs "HDFC Bank Limited"). */
export function holdingKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(ltd|limited|pvt|private|inc|corp|corporation|co|company|the|equity|shares?)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * One holding per line: "HDFC Bank 9.8%", "Reliance Industries, 7.2", or just a
 * name. A trailing number is read as the % weight.
 */
export function parseHoldings(text: string): Holding[] {
  const out: Holding[] = [];
  const seen = new Set<string>();
  for (const raw of String(text ?? '').split(/\r?\n|;/)) {
    const line = raw.replace(/^\s*(\d+[.)]\s+|[-•*]\s*)/, '').trim();
    if (!line) continue;
    const m = /^(.*?)[\s,:\t|-]+(\d{1,2}(?:\.\d+)?)\s*%?\s*$/.exec(line);
    const name = (m ? m[1] : line).replace(/[\s,:|-]+$/, '').trim();
    const weight = m ? parseFloat(m[2]) : null;
    const key = holdingKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, key, weight: weight != null && weight > 0 && weight <= 100 ? weight : null });
  }
  return out;
}

export interface OverlapResult {
  /** Weighted: sum of the smaller weight of each shared stock. Count: shared ÷ the shorter list. */
  pct: number;
  method: 'weight' | 'count';
  common: { name: string; a: number | null; b: number | null }[];
  countA: number;
  countB: number;
  level: 'low' | 'moderate' | 'high';
}

export function holdingsOverlap(aText: string, bText: string): OverlapResult | null {
  const a = parseHoldings(aText), b = parseHoldings(bText);
  if (!a.length || !b.length) return null;
  const bByKey = new Map(b.map(h => [h.key, h]));
  const common = a.filter(h => bByKey.has(h.key)).map(h => ({ name: h.name, a: h.weight, b: bByKey.get(h.key)!.weight }));
  const weighted = a.every(h => h.weight != null) && b.every(h => h.weight != null);
  const pct = weighted
    ? Math.min(100, common.reduce((s, c) => s + Math.min(c.a!, c.b!), 0))
    : (100 * common.length) / Math.min(a.length, b.length);
  const rounded = Math.round(pct);
  const level = rounded >= 50 ? 'high' : rounded >= 25 ? 'moderate' : 'low';
  common.sort((x, y) => (Math.min(y.a ?? 0, y.b ?? 0) - Math.min(x.a ?? 0, x.b ?? 0)) || x.name.localeCompare(y.name));
  return { pct: rounded, method: weighted ? 'weight' : 'count', common, countA: a.length, countB: b.length, level };
}

// ─── ETF or index fund? (plain-language comparison; no maths needed) ─────────

export const ETF_VS_INDEX: { topic: string; etf: string; index: string }[] = [
  { topic: 'How you buy', etf: 'On the stock exchange, through a demat + trading account, like a share.', index: 'From the fund house or any MF app, at the day’s NAV.' },
  { topic: 'SIP', etf: 'Only if your broker offers a stock SIP; you buy whole units.', index: 'Easy monthly SIP of any amount, even ₹100.' },
  { topic: 'Cost', etf: 'Usually the lowest expense ratio, plus brokerage and the bid-ask spread each trade.', index: 'A little higher expense ratio, no trading costs.' },
  { topic: 'Price you get', etf: 'The market price, which can sit above or below the real value (check volume and premium).', index: 'Always the exact NAV.' },
  { topic: 'Good fit when', etf: 'You already have a demat account and invest larger amounts now and then.', index: 'You want hands-off monthly investing.' },
];

// ─── Search results ──────────────────────────────────────────────────────────

export interface SchemeHit { schemeCode: number; schemeName: string }

/**
 * Order search hits so the variant most people mean comes first: Growth before
 * IDCW/dividend, Direct before Regular, then by name. Drops malformed rows.
 */
export function rankSchemes(hits: unknown, limit = 30): SchemeHit[] {
  if (!Array.isArray(hits)) return [];
  const clean = hits.filter((h): h is SchemeHit =>
    !!h && Number.isInteger((h as SchemeHit).schemeCode) && typeof (h as SchemeHit).schemeName === 'string');
  const score = (h: SchemeHit) => (isIdcw(h.schemeName) ? 2 : 0) + (planFromName(h.schemeName) === 'direct' ? 0 : 1);
  return clean
    .sort((a, b) => score(a) - score(b) || a.schemeName.localeCompare(b.schemeName))
    .slice(0, limit);
}

// ─── Display helpers (shared so phone and web word things the same) ─────────

/** +12.3% / −4.0% (one decimal, real minus sign). */
export function fmtSignedPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(1);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}%`;
}

/** ₹1.25 Cr / ₹85.3 L / ₹12,345 — compact Indian units for big results. */
export function fmtRupeesShort(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1)} L`;
  return `${sign}₹${Math.round(a).toLocaleString('en-IN')}`;
}

/** 13 Feb 2020 from a NavPoint time. */
export function fmtNavDate(t: number): string {
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
