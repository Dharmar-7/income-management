import { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '@/context/ThemeContext';
import type { Theme } from '@/lib/theme';
import { hSelect } from '@/lib/haptics';
import { fundHistory, searchFunds } from '@/lib/fundData';
import {
  ETF_VS_INDEX, FUND_CATEGORIES, FUND_INPUTS, RISK_FREE_PCT,
  categoryFromScheme, evaluateFund, feeImpact, fmtNavDate, fmtRupeesShort, fmtSignedPct,
  holdingsOverlap, isIdcw, isPassive, navStats, parseNavHistory, parseNum, planFromName, statsToInputs,
  type FundCategory, type NavStats, type Rating, type SchemeHit,
} from '@/lib/fundEval';

// Fund Check (phone): mutual funds and ETFs. Search a fund to pull its NAV
// history (returns, worst fall, rolling returns, auto-filled scorecard), or type
// the numbers in. Plus what fees cost you, a holdings overlap check and an ETF
// vs index fund explainer. Educational only — never a buy/sell call.

type Section = 'score' | 'fees' | 'overlap' | 'etf';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'score', label: '🧺 Scorecard' },
  { key: 'fees', label: '💸 Fees' },
  { key: 'overlap', label: '🔁 Overlap' },
  { key: 'etf', label: '⚖️ ETF vs Index' },
];

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function relevant(key: string, category: FundCategory): boolean {
  if (key === 'trackingError') return isPassive(category);
  if (key === 'premium') return category === 'etf';
  if (key === 'bench5' && isPassive(category)) return false;
  if (key === 'sharpe') return category !== 'debt' && category !== 'liquid';
  return true;
}

export default function FundCheckScreen() {
  const { theme: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);

  const [section, setSection] = useState<Section>('score');
  const [category, setCategory] = useState<FundCategory>('flexi');
  const [plan, setPlan] = useState<'direct' | 'regular'>('direct');
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<SchemeHit | null>(null);
  const [q, setQ] = useState('');

  const result = useMemo(() => evaluateFund(inputs, category, plan), [inputs, category, plan]);
  const setField = (key: string, text: string) => setInputs(prev => ({ ...prev, [key]: text }));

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

  // Fill the scorecard once per picked fund, when its history lands.
  const filledFor = useRef<number | null>(null);
  useEffect(() => {
    if (!picked || !history.data || filledFor.current === picked.schemeCode) return;
    filledFor.current = picked.schemeCode;
    const cat = categoryFromScheme(history.data.meta?.scheme_category, picked.schemeName);
    const next = stats ? statsToInputs(stats) : {};
    // One batched update from the fetched data (not a render loop).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (cat) setCategory(cat);
    setInputs(prev => ({ ...prev, ...next }));
  }, [picked, history.data, stats]);

  function pick(h: SchemeHit) {
    hSelect();
    setPicked(h);
    setPlan(planFromName(h.schemeName));
    const cat = categoryFromScheme('', h.schemeName);
    if (cat) setCategory(cat);
  }

  function clearFund() {
    setPicked(null);
    filledFor.current = null;
    setInputs({});
    setQ('');
  }

  const ratingColor = (r: Rating) => (r === 'good' ? c.success : r === 'ok' ? c.warning : c.danger);
  const verdictColor = result.verdict === 'Strong' ? c.success : result.verdict === 'Mixed' ? c.warning : c.danger;

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          Look up any Indian mutual fund or ETF to see how it has really behaved, what it costs, and how it compares with
          its index. A guide to the numbers, not a buy/sell call.
        </Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segRow}>
          {SECTIONS.map(s => (
            <TouchableOpacity
              key={s.key}
              style={[styles.seg, section === s.key && styles.segOn]}
              onPress={() => { hSelect(); setSection(s.key); }}
              accessibilityRole="tab"
              accessibilityState={{ selected: section === s.key }}
            >
              <Text style={[styles.segText, section === s.key && styles.segTextOn]}>{s.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {section === 'score' && (
          <>
            {/* ── Find a fund ── */}
            {picked ? (
              <View style={styles.card}>
                <View style={styles.pickedHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.kicker}>{history.data?.meta?.fund_house ?? 'FUND'}</Text>
                    <Text style={styles.pickedName}>{picked.schemeName}</Text>
                    {history.data?.meta?.scheme_category ? <Text style={styles.small}>{history.data.meta.scheme_category}</Text> : null}
                  </View>
                  <TouchableOpacity onPress={clearFund} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.link}>Change</Text>
                  </TouchableOpacity>
                </View>
                {isIdcw(picked.schemeName) && (
                  <Text style={styles.warnBox}>
                    This is an IDCW (dividend) option: its NAV drops at every payout, so returns below look lower than
                    what investors got. Pick the Growth option for a fair picture.
                  </Text>
                )}
                {history.isLoading && <ActivityIndicator color={c.primary} style={{ marginVertical: 8 }} />}
                {history.isError && (
                  <TouchableOpacity onPress={() => history.refetch()}>
                    <Text style={styles.errText}>{(history.error as Error).message} Tap to retry.</Text>
                  </TouchableOpacity>
                )}
                {stats && <NavStatsBlock s={stats} styles={styles} c={c} />}
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.label}>FIND A FUND OR ETF — FILLS THE NUMBERS IN</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Parag Parikh Flexi, Nifty 50 index"
                  placeholderTextColor={c.textFaint}
                  value={q}
                  onChangeText={setQ}
                  autoCorrect={false}
                  returnKeyType="search"
                />
                {q.trim().length > 0 && q.trim().length < 3 && <Text style={styles.small}>Type at least 3 letters.</Text>}
                {term.length >= 3 && q.trim().length >= 3 && (
                  <View style={{ marginTop: 6 }}>
                    {search.isFetching && !search.data && <ActivityIndicator color={c.primary} style={{ marginVertical: 8 }} />}
                    {search.isError && <Text style={styles.errText}>{(search.error as Error).message}</Text>}
                    {search.data?.length === 0 && <Text style={styles.small}>No funds match “{term}”.</Text>}
                    {search.data?.slice(0, 15).map(h => (
                      <TouchableOpacity key={h.schemeCode} style={styles.hit} onPress={() => pick(h)}>
                        <Text style={styles.hitName}>{h.schemeName}</Text>
                        <View style={styles.badges}>
                          {planFromName(h.schemeName) === 'direct' && <Text style={[styles.badge, { color: c.success }]}>Direct</Text>}
                          {isIdcw(h.schemeName) && <Text style={[styles.badge, { color: c.warning }]}>IDCW</Text>}
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* ── Category + plan ── */}
            <Text style={styles.label}>CATEGORY</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {FUND_CATEGORIES.map(cat => (
                <TouchableOpacity
                  key={cat.key}
                  style={[styles.chip, cat.key === category ? styles.chipOn : styles.chipIdle]}
                  onPress={() => setCategory(cat.key)}
                >
                  <Text style={[styles.chipText, { color: cat.key === category ? c.contrastText : c.textMuted }]}>{cat.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={styles.chipRow}>
              {(['direct', 'regular'] as const).map(p => (
                <TouchableOpacity key={p} style={[styles.chip, p === plan ? styles.chipOn : styles.chipIdle]} onPress={() => setPlan(p)}>
                  <Text style={[styles.chipText, { color: p === plan ? c.contrastText : c.textMuted }]}>{p === 'direct' ? 'Direct plan' : 'Regular plan'}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* ── Numbers ── */}
            <View style={styles.card}>
              <Text style={styles.groupTitle}>The numbers</Text>
              {FUND_INPUTS.filter(f => relevant(f.key, category)).map(f => (
                <View key={f.key} style={styles.mRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.mLabel}>{f.label}</Text>
                    <Text style={styles.mHelp}>{f.help}</Text>
                  </View>
                  <View style={styles.inputWrap}>
                    <TextInput
                      style={styles.mInput}
                      value={inputs[f.key] ?? ''}
                      onChangeText={t => setField(f.key, t)}
                      keyboardType="numbers-and-punctuation"
                      placeholder="—"
                      placeholderTextColor={c.textFaint}
                      accessibilityLabel={f.label}
                    />
                    <Text style={styles.unit}>{f.unit}</Text>
                  </View>
                </View>
              ))}
            </View>

            {/* ── Result ── */}
            {result.verdict ? (
              <>
                <View style={styles.scoreRow}>
                  <View style={[styles.scoreCircle, { borderColor: verdictColor }]}>
                    <Text style={[styles.scoreNum, { color: verdictColor }]}>{result.score}</Text>
                    <Text style={styles.scoreOf}>/100</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.verdict, { color: verdictColor }]}>{result.verdict} on the numbers</Text>
                    <Text style={styles.small}>based on {result.scoredCount} check{result.scoredCount === 1 ? '' : 's'}</Text>
                  </View>
                </View>
                {result.groups.filter(g => g.scored > 0).map(g => (
                  <View key={g.name} style={styles.card}>
                    <View style={styles.catHead}>
                      <Text style={styles.catName}>{g.name}</Text>
                      {g.pct != null && <Text style={styles.catPct}>{g.pct}%</Text>}
                    </View>
                    {g.pct != null && (
                      <View style={styles.track}>
                        <View style={[styles.fill, { width: `${g.pct}%`, backgroundColor: g.pct >= 70 ? c.success : g.pct >= 45 ? c.warning : c.danger }]} />
                      </View>
                    )}
                    {g.results.map(r => (
                      <View key={r.key} style={styles.metricRow}>
                        <View style={[styles.dot, { backgroundColor: ratingColor(r.rating) }]} />
                        <Text style={styles.metricLabel}>{r.label}</Text>
                        <Text style={[styles.metricVal, { color: ratingColor(r.rating) }]}>
                          {r.key.startsWith('excess') || r.key === 'trackDiff'
                            ? fmtSignedPct(r.value)
                            : `${r.value.toLocaleString('en-IN')}${r.unit === '%' ? '%' : r.unit ? ` ${r.unit}` : ''}`}
                        </Text>
                        <Text style={styles.metricHint}>{r.hint}</Text>
                      </View>
                    ))}
                  </View>
                ))}
              </>
            ) : (
              <Text style={styles.emptyHint}>Search a fund, or fill in a few numbers, to see the check.</Text>
            )}
            {result.notes.length > 0 && (
              <View style={styles.noteBox}>
                {result.notes.map((n, i) => <Text key={i} style={styles.noteText}>• {n}</Text>)}
              </View>
            )}
          </>
        )}

        {section === 'fees' && (
          <FeesSection styles={styles} c={c} suggestedTer={parseNum(inputs.expense)} plan={plan} />
        )}
        {section === 'overlap' && <OverlapSection styles={styles} c={c} />}
        {section === 'etf' && (
          <View style={styles.card}>
            <Text style={styles.body}>Both simply copy an index (like the Nifty 50). The difference is how you buy them and what that costs.</Text>
            {ETF_VS_INDEX.map(row => (
              <View key={row.topic} style={styles.etfRow}>
                <Text style={styles.etfTopic}>{row.topic}</Text>
                <Text style={styles.etfLine}><Text style={styles.etfTag}>ETF  </Text>{row.etf}</Text>
                <Text style={styles.etfLine}><Text style={styles.etfTag}>Index fund  </Text>{row.index}</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={styles.disclaimer}>
          Educational only — not investment advice. Past returns don’t predict future returns, and a “Strong” read isn’t a
          buy (nor “Weak” a sell). NAV data is from AMFI via mfapi.in. Check the latest factsheet before deciding.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

type Styles = ReturnType<typeof makeStyles>;

function NavStatsBlock({ s, styles, c }: { s: NavStats; styles: Styles; c: Theme }) {
  const r = s.returns;
  const periods: [string, number | null][] = [['1 yr', r['1y']], ['3 yr', r['3y']], ['5 yr', r['5y']], ['10 yr', r['10y']], ['Start', r.sinceStart]];
  return (
    <View style={{ gap: 8, marginTop: 8 }}>
      <View style={styles.retRow}>
        {periods.map(([label, v]) => (
          <View key={label} style={styles.retBox}>
            <Text style={[styles.retVal, { color: v == null ? c.textFaint : v >= 0 ? c.success : c.danger }]}>{fmtSignedPct(v)}</Text>
            <Text style={styles.retLabel}>{label}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.small}>Yearly (CAGR) for 3 years and more. NAV {s.latest.nav.toFixed(2)} on {fmtNavDate(s.latest.t)}; running since {fmtNavDate(s.inception.t)}.</Text>
      {s.maxDrawdown && (
        <Text style={styles.body}>
          📉 <Text style={styles.bold}>Worst fall:</Text> {fmtSignedPct(s.maxDrawdown.pct)} ({fmtNavDate(s.maxDrawdown.peak)} → {fmtNavDate(s.maxDrawdown.trough)}),{' '}
          {s.maxDrawdown.recoveredOn ? `back to its high by ${fmtNavDate(s.maxDrawdown.recoveredOn)}.` : 'not yet back to its high.'}
        </Text>
      )}
      {s.rolling3y && (
        <Text style={styles.body}>
          🔁 <Text style={styles.bold}>Any 3 years in a row:</Text> {fmtSignedPct(s.rolling3y.min)} to {fmtSignedPct(s.rolling3y.max)} a year,
          typically {fmtSignedPct(s.rolling3y.median)}. Positive in {s.rolling3y.pctPositive}% of periods; 10%+ in {s.rolling3y.pctAbove10}%.
        </Text>
      )}
      {s.volatility != null && (
        <Text style={styles.body}>
          〰️ <Text style={styles.bold}>Volatility:</Text> {s.volatility.toFixed(1)}% a year
          {s.sharpe != null ? ` · Sharpe ${s.sharpe.toFixed(2)} (vs ${RISK_FREE_PCT}% risk-free)` : ''}
        </Text>
      )}
    </View>
  );
}

function FeesSection({ styles, c, suggestedTer, plan }: { styles: Styles; c: Theme; suggestedTer: number | null; plan: 'direct' | 'regular' }) {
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
  const field = (label: string, value: string, set: (v: string) => void, unit: string) => (
    <View style={styles.mRow}>
      <Text style={[styles.mLabel, { flex: 1 }]}>{label}</Text>
      <View style={[styles.inputWrap, { width: 130 }]}>
        <TextInput style={styles.mInput} value={value} onChangeText={set} keyboardType="numbers-and-punctuation" accessibilityLabel={label} placeholderTextColor={c.textFaint} placeholder="—" />
        <Text style={styles.unit}>{unit}</Text>
      </View>
    </View>
  );
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.body}>
          The expense ratio comes out of your money every year, good market or bad. Compare two funds — or the Direct and
          Regular plan of one fund — to see what the gap adds up to.
        </Text>
        {field('Monthly SIP', monthly, setMonthly, '₹')}
        {field('One-time amount', lumpsum, setLumpsum, '₹')}
        {field('For how long', years, setYears, 'yrs')}
        {field('Return before fees', gross, setGross, '%')}
        {field('Fee of fund A (Direct)', terA, setTerA, '%')}
        {field('Fee of fund B (Regular)', terB, setTerB, '%')}
        <Text style={styles.small}>“Return before fees” is an assumption for the comparison, not a forecast.</Text>
      </View>
      <View style={styles.card}>
        {r ? (
          <>
            <Text style={styles.small}>You’d put in {fmtRupeesShort(r.invested)}.</Text>
            <View style={styles.feeRow}>
              <View style={[styles.feeBox, { borderColor: c.success }]}>
                <Text style={[styles.kicker, { color: c.success }]}>FUND A · {terA}%</Text>
                <Text style={styles.feeVal}>{fmtRupeesShort(r.valueA)}</Text>
              </View>
              <View style={[styles.feeBox, { borderColor: c.danger }]}>
                <Text style={[styles.kicker, { color: c.danger }]}>FUND B · {terB}%</Text>
                <Text style={styles.feeVal}>{fmtRupeesShort(r.valueB)}</Text>
              </View>
            </View>
            <Text style={styles.feeLine}>
              {Math.abs(r.difference) < 1 ? 'Same fee, same result.' : (
                <>The higher fee costs you <Text style={{ color: c.danger, fontWeight: '800' }}>{fmtRupeesShort(Math.abs(r.difference))}</Text> over {years} years ({Math.abs(r.pctOfA).toFixed(0)}% of the final amount).</>
              )}
            </Text>
          </>
        ) : (
          <Text style={styles.small}>Enter an amount, a period (up to 60 years) and two fees (0–5%).</Text>
        )}
      </View>
    </>
  );
}

function OverlapSection({ styles, c }: { styles: Styles; c: Theme }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const r = useMemo(() => holdingsOverlap(a, b), [a, b]);
  const levelText = {
    low: 'Low overlap — mostly different companies.',
    moderate: 'Moderate overlap — some doubling up.',
    high: 'High overlap — mostly the same companies, so holding both adds little diversification.',
  };
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.body}>Paste each fund’s top holdings (factsheet or app), one per line, with the % if you have it — e.g. “HDFC Bank 9.5”.</Text>
        <Text style={styles.label}>FUND A HOLDINGS</Text>
        <TextInput style={[styles.input, styles.area]} multiline value={a} onChangeText={setA} placeholder={'HDFC Bank 9.5\nICICI Bank 7.8'} placeholderTextColor={c.textFaint} accessibilityLabel="Fund A holdings" />
        <Text style={styles.label}>FUND B HOLDINGS</Text>
        <TextInput style={[styles.input, styles.area]} multiline value={b} onChangeText={setB} placeholder={'ICICI Bank 8.2\nReliance 7.0'} placeholderTextColor={c.textFaint} accessibilityLabel="Fund B holdings" />
      </View>
      <View style={styles.card}>
        {r ? (
          <>
            <Text style={[styles.overlapPct, { color: r.level === 'high' ? c.danger : r.level === 'moderate' ? c.warning : c.success }]}>{r.pct}% overlap</Text>
            <Text style={styles.body}>{levelText[r.level]}</Text>
            <Text style={styles.small}>
              {r.method === 'weight' ? 'Adds up the smaller weight of each shared company.' : `Counted by names (${r.common.length} shared of ${Math.min(r.countA, r.countB)}), since not every line had a %.`}
            </Text>
            {r.common.map(x => (
              <View key={x.name} style={styles.commonRow}>
                <Text style={styles.mLabel}>{x.name}</Text>
                {x.a != null && x.b != null && <Text style={styles.small}>{x.a}% · {x.b}%</Text>}
              </View>
            ))}
          </>
        ) : (
          <Text style={styles.small}>Paste holdings for both funds to see how much they overlap.</Text>
        )}
      </View>
    </>
  );
}

const makeStyles = (c: Theme) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.bg },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  intro: { fontSize: 13, color: c.textMuted, lineHeight: 19 },

  segRow: { gap: 8, paddingRight: 8 },
  seg: { borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.card },
  segOn: { backgroundColor: c.primary, borderColor: c.primary },
  segText: { fontSize: 13, fontWeight: '700', color: c.textMuted },
  segTextOn: { color: c.onColor },

  card: { backgroundColor: c.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: c.cardBorder, gap: 6 },
  label: { fontSize: 11.5, fontWeight: '800', color: c.textFaint, letterSpacing: 0.6, marginTop: 2 },
  kicker: { fontSize: 10.5, fontWeight: '800', color: c.textFaint, letterSpacing: 0.6 },
  input: {
    backgroundColor: c.inputBg, borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12,
    padding: 12, fontSize: 15, color: c.text,
  },
  area: { minHeight: 110, textAlignVertical: 'top' },
  small: { fontSize: 12, color: c.textMuted, lineHeight: 17 },
  body: { fontSize: 13, color: c.text, lineHeight: 19 },
  bold: { fontWeight: '800' },
  link: { fontSize: 14, fontWeight: '700', color: c.primary },
  errText: { fontSize: 13, color: c.danger },
  warnBox: { fontSize: 12, color: c.text, backgroundColor: c.chipBg, borderColor: c.warning, borderWidth: 1, borderRadius: 10, padding: 10, lineHeight: 17 },

  pickedHead: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  pickedName: { fontSize: 15, fontWeight: '800', color: c.text, marginTop: 2 },
  hit: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.cardBorder, flexDirection: 'row', alignItems: 'center', gap: 8 },
  hitName: { flex: 1, fontSize: 13.5, color: c.text },
  badges: { flexDirection: 'row', gap: 6 },
  badge: { fontSize: 10.5, fontWeight: '800' },

  retRow: { flexDirection: 'row', gap: 6 },
  retBox: { flex: 1, backgroundColor: c.chipBg, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  retVal: { fontSize: 13, fontWeight: '800' },
  retLabel: { fontSize: 10, color: c.textFaint, marginTop: 2 },

  chipRow: { flexDirection: 'row', gap: 8, paddingRight: 8, flexWrap: 'nowrap' },
  chip: { borderRadius: 99, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1 },
  chipIdle: { backgroundColor: c.card, borderColor: c.inputBorder },
  chipOn: { backgroundColor: c.contrast, borderColor: c.contrast },
  chipText: { fontSize: 13, fontWeight: '700' },

  groupTitle: { fontSize: 13, fontWeight: '800', color: c.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  mRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  mLabel: { fontSize: 14, color: c.text },
  mHelp: { fontSize: 11, color: c.textFaint, marginTop: 1 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 4, width: 118 },
  mInput: {
    flex: 1, backgroundColor: c.inputBg, borderWidth: 1, borderColor: c.inputBorder, borderRadius: 10,
    paddingVertical: 8, paddingHorizontal: 10, fontSize: 15, fontWeight: '600', color: c.text, textAlign: 'right',
  },
  unit: { fontSize: 11.5, color: c.textFaint, width: 30 },

  scoreRow: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    backgroundColor: c.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: c.cardBorder,
  },
  scoreCircle: { width: 82, height: 82, borderRadius: 41, borderWidth: 5, alignItems: 'center', justifyContent: 'center' },
  scoreNum: { fontSize: 28, fontWeight: '800' },
  scoreOf: { fontSize: 11, color: c.textFaint, marginTop: -2 },
  verdict: { fontSize: 18, fontWeight: '800' },

  catHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  catName: { fontSize: 13.5, fontWeight: '700', color: c.text },
  catPct: { fontSize: 13, fontWeight: '800', color: c.textMuted },
  track: { height: 6, backgroundColor: c.track, borderRadius: 99, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 99 },
  metricRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  metricLabel: { fontSize: 13.5, color: c.text, fontWeight: '500' },
  metricVal: { fontSize: 13.5, fontWeight: '800' },
  metricHint: { flexBasis: '100%', fontSize: 12, color: c.textMuted, marginLeft: 16 },

  noteBox: { backgroundColor: c.chipBg, borderRadius: 12, borderWidth: 1, borderColor: c.chipBorder, padding: 12, gap: 4 },
  noteText: { fontSize: 12, color: c.textMuted, lineHeight: 17 },

  feeRow: { flexDirection: 'row', gap: 10, marginVertical: 6 },
  feeBox: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 10, gap: 4 },
  feeVal: { fontSize: 19, fontWeight: '800', color: c.text },
  feeLine: { fontSize: 14, color: c.text, lineHeight: 20 },

  overlapPct: { fontSize: 28, fontWeight: '800' },
  commonRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: c.cardBorder },

  etfRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.cardBorder, gap: 3 },
  etfTopic: { fontSize: 13.5, fontWeight: '800', color: c.text },
  etfLine: { fontSize: 12.5, color: c.textMuted, lineHeight: 18 },
  etfTag: { fontWeight: '800', color: c.text },

  emptyHint: { fontSize: 13, color: c.textFaint, textAlign: 'center', marginTop: 4 },
  disclaimer: { fontSize: 11, color: c.textFaint, lineHeight: 16, fontStyle: 'italic', marginTop: 4 },
});
