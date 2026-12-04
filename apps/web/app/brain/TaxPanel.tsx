'use client';

import { useMemo, useState } from 'react';
import { compareRegimes, verdictLine, EMPTY_TAX_INPUT, RULES, type RegimeResult } from '@income/core/brain/tax';
import { cashflowBasics } from '@income/core/brain/planners';
import { inr } from '@income/core/brain/core';
import { useMoneyProfile, type BrainData } from '@/lib/brainData';
import { useToast } from '@/context/ToastContext';
import { primaryBtn } from '@/components/ui';
import { Card, Muted, Faint, ListRow, NumberField, Toggle, toNum, linkCls, tone } from './ui';

// 🧾 Tax — old vs new regime, side by side, for your income and deductions.

export default function TaxPanel({ data }: { data: BrainData }) {
  const toast = useToast();
  const { profile, update } = useMoneyProfile();

  const [gross, setGross] = useState('');
  const [salaried, setSalaried] = useState(true);
  const [showDeductions, setShowDeductions] = useState(false);
  const [d80c, setD80c] = useState('');
  const [d80dSelf, setD80dSelf] = useState('');
  const [d80dParents, setD80dParents] = useState('');
  const [parentsSenior, setParentsSenior] = useState(false);
  const [nps, setNps] = useState('');
  const [hra, setHra] = useState('');
  const [homeLoan, setHomeLoan] = useState('');
  const [other, setOther] = useState('');

  const basics = useMemo(() => cashflowBasics(data.txs, new Date()), [data.txs]);
  const income = toNum(gross);

  const cmp = useMemo(() => income > 0 ? compareRegimes({
    ...EMPTY_TAX_INPUT,
    grossIncome: income, salaried, age: profile.age,
    sec80C: toNum(d80c), sec80dSelf: toNum(d80dSelf), sec80dParents: toNum(d80dParents), parentsSenior,
    nps80ccd1b: toNum(nps), hraExemption: toNum(hra), homeLoanInterest: toNum(homeLoan), otherDeductions: toNum(other),
  }) : null, [income, salaried, profile.age, d80c, d80dSelf, d80dParents, parentsSenior, nps, hra, homeLoan, other]);

  function adoptRegime(regime: 'old' | 'new') {
    update({ regime });
    toast.show(`Saved: ${regime === 'new' ? 'New' : 'Old'} regime. The Coach's calendar now follows it.`, { type: 'success' });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <Card title={`🧾 Old vs new regime · FY ${RULES.fy}`}>
          <NumberField
            label="Annual income (₹)"
            value={gross}
            onChange={setGross}
            placeholder="e.g. 1500000"
            hint="Gross salary + other income before tax. Exclude capital gains."
          />
          {basics.avgIncome > 0 && (
            <button type="button" className={linkCls} onClick={() => setGross(String(Math.round(basics.avgIncome * 12)))}>
              Use my average income × 12 ({inr(basics.avgIncome * 12)})
            </button>
          )}
          <Toggle label="I'm salaried (standard deduction)" checked={salaried} onChange={setSalaried} />
          {profile.age == null && <Faint>Set your age in the Investment Coach profile for senior-citizen slabs.</Faint>}

          <button type="button" className={`${linkCls} block py-0.5`} onClick={() => setShowDeductions(v => !v)} aria-expanded={showDeductions}>
            {showDeductions ? '− Hide' : '+ Add'} old-regime deductions (80C, 80D, HRA, home loan…)
          </button>
          {showDeductions && (
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField label="80C: ELSS, PPF, EPF, LIC, tuition" value={d80c} onChange={setD80c} hint={`Capped at ${inr(RULES.oldRegime.caps.sec80C)}.`} />
              <NumberField label="80CCD(1B): your own NPS" value={nps} onChange={setNps} hint={`Up to ${inr(RULES.oldRegime.caps.nps80ccd1b)}.`} />
              <NumberField label="80D: health insurance (you & family)" value={d80dSelf} onChange={setD80dSelf} />
              <NumberField label="80D: health insurance (parents)" value={d80dParents} onChange={setD80dParents} />
              <div className="sm:col-span-2">
                <Toggle label="Parents are 60+" checked={parentsSenior} onChange={setParentsSenior} />
              </div>
              <NumberField label="HRA exemption" value={hra} onChange={setHra} hint="The exempt part shown on your payslip / Form 16." />
              <NumberField label="Home loan interest, 24(b)" value={homeLoan} onChange={setHomeLoan} hint={`Self-occupied: up to ${inr(RULES.oldRegime.caps.homeLoan24b)}.`} />
              <NumberField label="Other deductions (80E, 80G…)" value={other} onChange={setOther} />
            </div>
          )}
        </Card>

        {cmp && (
          <Card title="Result">
            <p className={`text-base font-extrabold leading-snug ${cmp.better === 'same' ? tone.text : tone.success}`}>
              {cmp.better === 'same' ? '⚖️' : '✅'} {verdictLine(cmp)}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <RegimeCol r={cmp.new} title="New regime" best={cmp.better === 'new'} />
              <RegimeCol r={cmp.old} title="Old regime" best={cmp.better === 'old'} />
            </div>
            {cmp.oldBreakEven != null && (
              <Muted>The old regime would only win with about {inr(cmp.oldBreakEven)} more in deductions than you&apos;ve entered.</Muted>
            )}
            {cmp.better !== 'same' && profile.regime !== cmp.better && (
              <button type="button" className={`w-full ${primaryBtn}`} onClick={() => adoptRegime(cmp.better as 'old' | 'new')}>
                Set {cmp.better === 'new' ? 'New' : 'Old'} as my regime
              </button>
            )}
          </Card>
        )}
      </div>

      {cmp && (
        <Card title="How it's worked out">
          <div className="grid gap-6 md:grid-cols-2">
            {[cmp.new, cmp.old].map(r => (
              <div key={r.regime} className="space-y-0.5">
                <p className="text-sm font-extrabold text-gray-900 dark:text-white mb-1">{r.regime === 'new' ? 'New' : 'Old'} regime</p>
                {r.deductions.map(d => <ListRow key={d.label} label={d.label} value={`− ${inr(d.amount)}`} />)}
                <ListRow label="Taxable income" value={inr(r.taxable)} />
                <ListRow label="Tax on slabs" value={inr(r.slabTax)} />
                {r.rebate > 0 && <ListRow label="Rebate 87A / marginal relief" value={`− ${inr(r.rebate)}`} valueColor="success" />}
                <ListRow label="Health & education cess (4%)" value={inr(r.cess)} />
                <ListRow label="Total tax" value={inr(r.total)} sub={`${r.effectiveRate.toFixed(1)}% of income`} />
              </div>
            ))}
          </div>
        </Card>
      )}

      <Faint>
        Estimate using FY {RULES.fy} rules, which change with each Union Budget. Not included: surcharge (income above ₹50L){cmp?.surchargeNote ? ', which applies to you' : ''}, capital gains, and employer NPS 80CCD(2). Confirm with Form 16 or a CA before filing.
      </Faint>
    </div>
  );
}

function RegimeCol({ r, title, best }: { r: RegimeResult; title: string; best: boolean }) {
  return (
    <div
      data-testid={`regime-${r.regime}`}
      className={`rounded-xl border-2 p-3 space-y-0.5 bg-gray-50 dark:bg-gray-800 ${best ? 'border-emerald-500 dark:border-emerald-400' : 'border-gray-100 dark:border-white/10'}`}
    >
      <p className="text-xs font-extrabold uppercase tracking-wide text-gray-500 dark:text-gray-400">{title}{best ? ' ⭐' : ''}</p>
      <p className={`text-xl font-extrabold ${best ? tone.success : tone.text}`}>{inr(r.total)}</p>
      <p className="text-xs text-gray-400 dark:text-gray-500">taxable {inr(r.taxable)}</p>
    </div>
  );
}
