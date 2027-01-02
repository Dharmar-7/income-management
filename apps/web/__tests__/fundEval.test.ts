/**
 * Fund Check maths (packages/core/fundEval): scorecard, NAV history stats,
 * fee impact, holdings overlap and AMFI category mapping. Synthetic data only.
 */
import {
  evaluateFund, parseNavHistory, navStats, trailingReturn, statsToInputs, feeImpact,
  parseHoldings, holdingsOverlap, categoryFromScheme, planFromName, isIdcw, parseNum, rankSchemes,
  fmtSignedPct, fmtRupeesShort, fmtNavDate, type NavPoint,
} from '@income/core/fundEval';

const ddmmyyyy = (t: number) => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
};
const DAY = 86_400_000;

/** Daily NAVs growing at `annual`% for `years`, ending 2026-12-31 (newest first, like mfapi). */
function history(years: number, annual: number, start = 10) {
  const end = Date.UTC(2026, 11, 31);
  const days = Math.round(years * 365.25);
  const rows = [];
  for (let i = days; i >= 0; i--) {
    const t = end - i * DAY;
    rows.push({ date: ddmmyyyy(t), nav: (start * Math.pow(1 + annual / 100, (days - i) / 365.25)).toFixed(4) });
  }
  return rows.reverse();
}

describe('parseNum', () => {
  it('reads commas, % and ₹, and rejects junk', () => {
    expect(parseNum('1,250')).toBe(1250);
    expect(parseNum('₹ 0.65%')).toBe(0.65);
    expect(parseNum('-1.2')).toBe(-1.2);
    expect(parseNum('')).toBeNull();
    expect(parseNum('abc')).toBeNull();
    expect(parseNum(undefined)).toBeNull();
  });
});

describe('evaluateFund', () => {
  it('rates an active fund on cost, vs-benchmark, risk and size', () => {
    const r = evaluateFund({ expense: '0.6', ret3: '18', bench3: '15', ret5: '16', bench5: '16.5', stdDev: '13', sharpe: '1.2', aum: '20,000', age: '12' }, 'flexi');
    const byKey = Object.fromEntries(r.groups.flatMap(g => g.results).map(x => [x.key, x]));
    expect(byKey.expense.rating).toBe('good');
    expect(byKey.excess3).toMatchObject({ value: 3, rating: 'good' });
    expect(byKey.excess5).toMatchObject({ value: -0.5, rating: 'ok' });
    expect(byKey.aum.value).toBe(20000);
    expect(r.verdict).toBe('Strong');
    expect(r.scoredCount).toBe(7);
  });

  it('judges index funds on tracking, not on "beating" the index, and skips active-only metrics', () => {
    const r = evaluateFund({ expense: '0.2', ret3: '13.8', bench3: '14', trackingError: '0.05', premium: '2' }, 'index');
    const keys = r.groups.flatMap(g => g.results).map(x => x.key);
    expect(keys).toEqual(expect.arrayContaining(['expense', 'trackDiff', 'trackingError']));
    expect(keys).not.toContain('excess3');
    expect(keys).not.toContain('premium'); // ETF-only
    const gap = r.groups.find(g => g.name === 'Tracking')!.results.find(x => x.key === 'trackDiff')!;
    expect(gap).toMatchObject({ value: -0.2, rating: 'good' });
  });

  it('rates an ETF premium by size either way', () => {
    const disc = evaluateFund({ premium: '-1' }, 'etf').groups.flatMap(g => g.results)[0];
    expect(disc.rating).toBe('weak');
    expect(evaluateFund({ premium: '0.1' }, 'etf').groups.flatMap(g => g.results)[0].rating).toBe('good');
  });

  it('uses category bands: 1% is cheap for small cap but expensive for an index fund', () => {
    const cost = (cat: 'small' | 'index') => evaluateFund({ expense: '1' }, cat).groups[0].results[0].rating;
    expect(cost('small')).toBe('ok');
    expect(cost('index')).toBe('weak');
  });

  it('skips Sharpe for debt funds and notes missing benchmarks and Regular plans', () => {
    const r = evaluateFund({ sharpe: '0.2', ret3: '7' }, 'debt', 'regular');
    expect(r.scoredCount).toBe(0);
    expect(r.verdict).toBeNull();
    expect(r.notes.join(' ')).toMatch(/benchmark/);
    expect(r.notes.join(' ')).toMatch(/Regular plans/);
  });

  it('returns nothing to score for an empty form', () => {
    expect(evaluateFund({}, 'large')).toMatchObject({ score: null, verdict: null, scoredCount: 0 });
  });
});

describe('parseNavHistory', () => {
  it('parses dd-mm-yyyy, sorts ascending, drops bad and duplicate rows', () => {
    const pts = parseNavHistory([
      { date: '02-01-2026', nav: '11' }, { date: '01-01-2026', nav: '10' },
      { date: '01-01-2026', nav: '99' }, { date: 'bad', nav: '1' }, { date: '03-01-2026', nav: '0' },
      { date: '04-01-2026', nav: 'x' },
    ]);
    expect(pts.map(p => p.nav)).toEqual([10, 11]);
    expect(pts[0].t).toBe(Date.UTC(2026, 0, 1));
    expect(parseNavHistory(null)).toEqual([]);
  });
});

describe('navStats', () => {
  it('recovers the growth rate from a steady history, with no drawdown and zero volatility', () => {
    const s = navStats(parseNavHistory(history(6, 12)))!;
    expect(s.returns['1y']).toBeCloseTo(12, 0);
    expect(s.returns['3y']).toBeCloseTo(12, 1);
    expect(s.returns['5y']).toBeCloseTo(12, 1);
    expect(s.returns['10y']).toBeNull(); // too young
    expect(s.ageYears).toBeCloseTo(6, 1);
    expect(s.maxDrawdown).toBeNull();
    expect(s.volatility!).toBeLessThan(0.5); // only month-length noise
    expect(s.rolling3y!.min).toBeCloseTo(12, 0);
    expect(s.rolling3y!.pctPositive).toBe(100);
    expect(s.rolling3y!.pctAbove10).toBe(100);
  });

  it('finds the worst fall and when it recovered', () => {
    const base = Date.UTC(2020, 0, 1);
    const navs = [100, 120, 90, 60, 80, 125, 130];
    const pts: NavPoint[] = navs.map((nav, i) => ({ t: base + i * 30 * DAY, nav }));
    const s = navStats(pts)!;
    expect(s.maxDrawdown!.pct).toBeCloseTo(-50, 5);
    expect(s.maxDrawdown!.peak).toBe(pts[1].t);
    expect(s.maxDrawdown!.trough).toBe(pts[3].t);
    expect(s.maxDrawdown!.recoveredOn).toBe(pts[5].t);
  });

  it('leaves an unrecovered fall open, and returns null for too little data', () => {
    const base = Date.UTC(2025, 0, 1);
    const s = navStats([{ t: base, nav: 10 }, { t: base + DAY, nav: 8 }])!;
    expect(s.maxDrawdown!.recoveredOn).toBeNull();
    expect(s.returns['1y']).toBeNull();
    expect(navStats([{ t: base, nav: 10 }])).toBeNull();
  });

  it('measures volatility from monthly swings', () => {
    const base = Date.UTC(2022, 0, 15);
    // Alternating +5% / −5% months for 3 years.
    const pts: NavPoint[] = [];
    let nav = 100;
    for (let m = 0; m <= 36; m++) {
      pts.push({ t: Date.UTC(2022, m, 28), nav });
      nav *= m % 2 ? 0.95 : 1.05;
    }
    void base;
    const s = navStats(pts)!;
    expect(s.volatility!).toBeGreaterThan(15);
    expect(s.volatility!).toBeLessThan(20);
  });

  it('turns stats into scorecard inputs', () => {
    const s = navStats(parseNavHistory(history(6, 12)))!;
    expect(statsToInputs(s)).toMatchObject({ ret3: '12', ret5: '12', age: '6' });
  });

  it('trailingReturn needs enough history', () => {
    const pts = parseNavHistory(history(2, 10));
    expect(trailingReturn(pts, 3)).toBeNull();
    expect(trailingReturn(pts, 1)).toBeCloseTo(10, 0);
  });
});

describe('feeImpact', () => {
  it('shows how much a 1% higher fee costs on a ₹10,000 SIP over 20 years', () => {
    const r = feeImpact({ monthly: 10000, lumpsum: 0, years: 20, grossReturn: 12, terA: 0.6, terB: 1.6 })!;
    expect(r.invested).toBe(2_400_000);
    expect(r.valueA).toBeGreaterThan(r.valueB);
    // ~₹85L vs ~₹76L at these rates: roughly a lakh a year of difference.
    expect(r.difference).toBeGreaterThan(700_000);
    expect(r.difference).toBeLessThan(1_200_000);
    expect(r.pctOfA).toBeGreaterThan(8);
  });

  it('handles a lump sum with no SIP, and equal fees', () => {
    const r = feeImpact({ monthly: 0, lumpsum: 100000, years: 10, grossReturn: 10, terA: 0, terB: 0 })!;
    expect(r.valueA).toBeCloseTo(100000 * Math.pow(1.1, 10), -1);
    expect(r.difference).toBeCloseTo(0, 6);
  });

  it('rejects nonsense', () => {
    expect(feeImpact({ monthly: 0, lumpsum: 0, years: 10, grossReturn: 12, terA: 1, terB: 2 })).toBeNull();
    expect(feeImpact({ monthly: 1000, lumpsum: 0, years: 0, grossReturn: 12, terA: 1, terB: 2 })).toBeNull();
    expect(feeImpact({ monthly: 1000, lumpsum: 0, years: 10, grossReturn: 12, terA: 1, terB: 9 })).toBeNull();
    expect(feeImpact({ monthly: NaN, lumpsum: 0, years: 10, grossReturn: 12, terA: 1, terB: 2 })).toBeNull();
  });
});

describe('holdings overlap', () => {
  it('parses names with weights in several formats and normalises company names', () => {
    const h = parseHoldings('1. HDFC Bank Ltd. 9.5%\n- Reliance Industries, 7.2\nInfosys Limited\t5\n\nHDFC Bank Limited 3');
    expect(h.map(x => x.name)).toEqual(['HDFC Bank Ltd.', 'Reliance Industries', 'Infosys Limited']);
    expect(h.map(x => x.weight)).toEqual([9.5, 7.2, 5]);
    expect(h[0].key).toBe('hdfc bank');
  });

  it('weighted overlap adds the smaller weight of each shared company', () => {
    const r = holdingsOverlap(
      'HDFC Bank 10\nICICI Bank 8\nInfosys 6\nITC 4',
      'HDFC Bank Limited 7\nICICI Bank Ltd 9\nTCS 5',
    )!;
    expect(r.method).toBe('weight');
    expect(r.pct).toBe(15); // min(10,7) + min(8,9)
    expect(r.common.map(c => c.name)).toEqual(['ICICI Bank', 'HDFC Bank']);
    expect(r.level).toBe('low');
  });

  it('falls back to counting shared names when weights are missing', () => {
    const r = holdingsOverlap('A Corp\nB Ltd\nC Inc\nD', 'A\nB\nE')!;
    expect(r.method).toBe('count');
    expect(r.pct).toBe(67); // 2 shared ÷ 3 (shorter list)
    expect(r.level).toBe('high');
  });

  it('returns null when a list is empty', () => {
    expect(holdingsOverlap('', 'A')).toBeNull();
  });
});

describe('AMFI scheme details', () => {
  it('maps AMFI categories and names to our categories', () => {
    expect(categoryFromScheme('Equity Scheme - Flexi Cap Fund')).toBe('flexi');
    expect(categoryFromScheme('Other Scheme - Index Funds')).toBe('index');
    expect(categoryFromScheme('Other Scheme - Other  ETFs')).toBe('etf');
    expect(categoryFromScheme('Equity Scheme - Large & Mid Cap Fund')).toBe('flexi');
    expect(categoryFromScheme('Equity Scheme - Mid Cap Fund')).toBe('mid');
    expect(categoryFromScheme('Equity Scheme - ELSS')).toBe('elss');
    expect(categoryFromScheme('Debt Scheme - Liquid Fund')).toBe('liquid');
    expect(categoryFromScheme('Debt Scheme - Gilt Fund')).toBe('debt');
    expect(categoryFromScheme('Hybrid Scheme - Aggressive Hybrid Fund')).toBe('hybrid');
    expect(categoryFromScheme('Other Scheme - FoF Overseas', 'Motilal Oswal Nasdaq 100 FOF')).toBe('intl');
    expect(categoryFromScheme('', 'Nippon India ETF Nifty BeES')).toBe('etf');
    expect(categoryFromScheme(null)).toBeNull();
  });

  it('reads the plan and spots IDCW variants', () => {
    expect(planFromName('X Fund - Direct Plan - Growth')).toBe('direct');
    expect(planFromName('X Fund - Regular Plan - Growth')).toBe('regular');
    expect(isIdcw('X Fund - Direct Plan - Monthly IDCW Payout')).toBe(true);
    expect(isIdcw('X Fund - Direct Plan - Growth')).toBe(false);
  });
});

describe('rankSchemes', () => {
  it('puts Direct Growth first, IDCW last, and drops junk', () => {
    const out = rankSchemes([
      { schemeCode: 1, schemeName: 'X Fund - Regular Plan - Monthly IDCW Payout' },
      { schemeCode: 2, schemeName: 'X Fund - Regular Plan - Growth' },
      { schemeCode: 3, schemeName: 'X Fund - Direct Plan - Growth' },
      { schemeCode: 'bad', schemeName: 'nope' },
      null,
    ]);
    expect(out.map(h => h.schemeCode)).toEqual([3, 2, 1]);
    expect(rankSchemes('nope')).toEqual([]);
  });
});

describe('display helpers', () => {
  it('formats signed percents, compact rupees and dates', () => {
    expect(fmtSignedPct(12.345)).toBe('+12.3%');
    expect(fmtSignedPct(-4)).toBe('−4.0%');
    expect(fmtSignedPct(null)).toBe('—');
    expect(fmtRupeesShort(12_500_000)).toBe('₹1.25 Cr');
    expect(fmtRupeesShort(853_000)).toBe('₹8.5 L');
    expect(fmtRupeesShort(12345)).toBe('₹12,345');
    expect(fmtRupeesShort(-250000)).toBe('−₹2.5 L');
    expect(fmtNavDate(Date.UTC(2020, 1, 13))).toBe('13 Feb 2020');
  });
});
