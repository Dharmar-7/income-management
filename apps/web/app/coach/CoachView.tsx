'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { useMoneyProfile } from '@/lib/brainData';
import { useSafetyNet } from '@/lib/safetyNet';
import { cardCls, Chips, ghostBtn, inputCls, labelCls, PageHeader, primaryBtn } from '@/components/ui';
import {
  checkPortfolio, readinessSteps, planGoals, calendarFor, calendarContext, inr, LEARN,
  type SavingInput, type LoanInput, type GoalInput, type MoneyProfile, type Risk, type TaxRegime,
  type StepStatus, type CalendarItem, type ReadinessStep, type CalendarContext,
} from '@income/core/investCoach';

// Web version of the phone's Investment Coach: a rules-and-maths investing
// guide. Reads the same cached data as Savings / Loans / Safety Net (same React
// Query keys), plus the money profile kept in this browser.

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const FY_ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]; // Indian financial year

const STATUS_ICON: Record<StepStatus, string> = { done: '✅', partial: '🟡', todo: '⭕', unknown: '❔' };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// The shared logic speaks in phone (expo-router) paths: '/(tabs)/loans' → '/loans'.
const webHref = (href: string) => href.replace(/^\/\(tabs\)/, '') || '/';

export default function CoachView() {
  const { getToken } = useAuth();
  const { profile, update, isSetUp, loading: profileLoading } = useMoneyProfile();
  const [editing, setEditing] = useState(false);
  const safety = useSafetyNet();

  // Same query keys as the Savings and Loans pages, so the cache is shared.
  const savingsQ = useQuery<SavingInput[]>({
    queryKey: ['savings-list'],
    queryFn: async () => apiFetch<SavingInput[]>('/savings', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });
  const loansQ = useQuery<LoanInput[]>({
    queryKey: ['loans'],
    queryFn: async () => apiFetch<LoanInput[]>('/loans', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });
  const goalsQ = useQuery<GoalInput[]>({
    queryKey: ['goals'],
    queryFn: async () => apiFetch<GoalInput[]>('/goals', (await getToken())!),
    staleTime: 2 * 60 * 1000,
  });

  const savings = useMemo(() => savingsQ.data ?? [], [savingsQ.data]);
  const loans = useMemo(() => loansQ.data ?? [], [loansQ.data]);
  const goals = useMemo(() => goalsQ.data ?? [], [goalsQ.data]);

  const portfolio = useMemo(() => checkPortfolio(savings, profile), [savings, profile]);
  const steps = useMemo(
    () => readinessSteps({ survivalMonths: safety.survivalMonths, loans, profile, savings }),
    [safety.survivalMonths, loans, profile, savings],
  );
  const goalPlans = useMemo(() => planGoals(goals), [goals]);
  const ctx = useMemo(() => calendarContext(savings, profile), [savings, profile]);

  const loading = savingsQ.isLoading || loansQ.isLoading || goalsQ.isLoading;
  const refreshing = savingsQ.isFetching || loansQ.isFetching || goalsQ.isFetching || safety.refreshing;

  function refresh() {
    savingsQ.refetch(); loansQ.refetch(); goalsQ.refetch(); safety.refetch();
  }

  return (
    <div>
      <PageHeader
        title="🧭 Investment Coach"
        subtitle="Rules and maths, not predictions. Educational, not investment advice."
        action={
          <button onClick={refresh} disabled={refreshing} className={ghostBtn}>
            {refreshing ? 'Refreshing…' : '↻ Refresh'}
          </button>
        }
      />

      <div className="space-y-6">
        {profileLoading ? (
          // Reading this browser's saved profile (one tick): don't flash the editor.
          <div className={`${cardCls} h-20 animate-pulse`} />
        ) : !isSetUp || editing ? (
          <ProfileEditor
            initial={profile}
            onSave={next => { update(next); setEditing(false); }}
            onCancel={isSetUp ? () => setEditing(false) : undefined}
          />
        ) : (
          <div className={`${cardCls} p-5 flex items-center justify-between gap-4 flex-wrap`}>
            <div>
              <h2 className="font-semibold text-gray-900 dark:text-white">👤 Your money profile</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Age {profile.age} · {cap(profile.risk)} risk · {cap(profile.regime)} tax regime
              </p>
            </div>
            <button onClick={() => setEditing(true)} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">
              Edit
            </button>
          </div>
        )}

        {loading ? (
          <div className="grid gap-4 lg:grid-cols-2" aria-label="Loading">
            {[0, 1, 2].map(i => <div key={i} className={`${cardCls} h-40 animate-pulse`} />)}
          </div>
        ) : (
          <>
            <div className="grid gap-6 lg:grid-cols-2 items-start">
              {/* 1 · Readiness */}
              <div>
                <Section n={1} title="Are you ready to invest?" />
                <ReadinessCard steps={steps} />
              </div>

              {/* 2 · Portfolio */}
              <div>
                <Section n={2} title="Your investment mix" />
                {portfolio.hasHoldings ? (
                  <div className={`${cardCls} p-5 space-y-4`}>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Total invested value: <strong className="font-bold text-gray-900 dark:text-white">{inr(portfolio.allocation.total)}</strong>
                    </p>
                    <AllocationRow label="Equity" actual={portfolio.allocation.pct.equity} target={portfolio.target.equity} color="bg-indigo-500" />
                    <AllocationRow label="Debt" actual={portfolio.allocation.pct.debt} target={portfolio.target.debt} color="bg-teal-500" />
                    <AllocationRow label="Gold" actual={portfolio.allocation.pct.gold} target={portfolio.target.gold} color="bg-amber-500" />
                    {!isSetUp && <p className="text-xs text-gray-400">Target uses a default. Set your age above for a personal one.</p>}
                    <ul className="space-y-1.5">
                      {portfolio.messages.map((m, i) => (
                        <li key={i} className="text-sm text-gray-800 dark:text-gray-200">
                          {m.tone === 'good' ? '✅' : m.tone === 'warn' ? '⚠️' : '💡'}  {m.text}
                        </li>
                      ))}
                    </ul>
                    {portfolio.assumptions.map((a, i) => <p key={i} className="text-xs text-gray-400">• {a}</p>)}
                    <p className="text-xs text-gray-400">
                      Target = &quot;100 minus age&quot; in equity, adjusted for your risk comfort, with 10% gold. A common rule of thumb, not a prescription.
                    </p>
                  </div>
                ) : (
                  <EmptyCard
                    text="No investments added yet. Add them in Savings to see your mix against your target."
                    action="Open Savings" href="/savings"
                  />
                )}
              </div>

              {/* 3 · Goals */}
              <div>
                <Section n={3} title="Your goals" />
                {goalPlans.length > 0 ? (
                  <div className={`${cardCls} p-5`}>
                    {goalPlans.map((p, i) => (
                      <div key={p.goal.id} className={`space-y-1 ${i > 0 ? 'border-t border-gray-100 dark:border-white/10 pt-3 mt-3' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-gray-900 dark:text-white">{p.goal.icon} {p.goal.name}</span>
                          {p.remaining > 0 && <span className="text-sm font-semibold text-gray-500 dark:text-gray-400">{inr(p.remaining)} to go</span>}
                        </div>
                        {p.monthlyNeeded != null && p.monthsLeft != null && (
                          <p className="text-sm text-gray-500 dark:text-gray-400">≈ {inr(p.monthlyNeeded)}/month for {p.monthsLeft} month{p.monthsLeft === 1 ? '' : 's'}</p>
                        )}
                        <p className="text-sm font-medium text-indigo-600 dark:text-indigo-300">{p.suggestion}</p>
                      </div>
                    ))}
                    <p className="text-xs text-gray-400 mt-4">Monthly amounts ignore returns, so they err on the safe side.</p>
                  </div>
                ) : (
                  <EmptyCard
                    text="No goals yet. Add one (with a target date) in Savings and we'll match it to the right kind of investment."
                    action="Add a goal" href="/savings?add=goal#goals"
                  />
                )}
              </div>

              {/* 4 · Calendar */}
              <div>
                <Section n={4} title="Money calendar" />
                <CalendarCard ctx={ctx} />
              </div>
            </div>

            {/* 5 · Learn */}
            <div>
              <Section n={5} title="Learn: sectors without predictions" />
              <LearnCards />
            </div>

            <p className="text-xs text-gray-400 text-center max-w-3xl mx-auto leading-relaxed">
              Tax figures follow the rules as of FY 2025-26, which change with each Union Budget. Double-check before acting, and talk to a SEBI-registered adviser or a CA for big decisions.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Profile editor ──────────────────────────────────────────────────────────

function ProfileEditor({ initial, onSave, onCancel }: {
  initial: MoneyProfile;
  onSave: (p: MoneyProfile) => void;
  onCancel?: () => void;
}) {
  const toast = useToast();
  const [age, setAge] = useState(initial.age != null ? String(initial.age) : '');
  const [risk, setRisk] = useState<Risk>(initial.risk);
  const [regime, setRegime] = useState<TaxRegime>(initial.regime);
  const [health, setHealth] = useState(initial.hasHealthInsurance);
  const [dependents, setDependents] = useState(initial.hasDependents);
  const [term, setTerm] = useState(initial.hasTermInsurance);

  function save(e: FormEvent) {
    e.preventDefault();
    const n = Number(age.replace(/[^0-9]/g, ''));
    if (!n || n < 18 || n > 80) {
      toast.show('Enter an age between 18 and 80', { type: 'error' });
      return;
    }
    onSave({ age: n, risk, regime, hasHealthInsurance: health, hasDependents: dependents, hasTermInsurance: term });
    toast.show('Profile saved', { type: 'success' });
  }

  return (
    <form onSubmit={save} className={`${cardCls} p-5 space-y-5`}>
      <div>
        <h2 className="font-semibold text-gray-900 dark:text-white">👤 Your money profile</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Stays in this browser. Used to personalise targets and the calendar.</p>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <div>
          <label htmlFor="coach-age" className={labelCls}>Age</label>
          <input
            id="coach-age"
            className={`${inputCls} max-w-[8rem]`}
            value={age}
            onChange={e => setAge(e.target.value)}
            inputMode="numeric"
            placeholder="e.g. 28"
            maxLength={2}
          />
        </div>
        <div>
          <span className={labelCls}>Risk comfort</span>
          <Chips<Risk>
            options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]}
            value={risk}
            onChange={setRisk}
          />
          <p className="text-xs text-gray-400 mt-2">Low = a 20% drop would make you sell. High = you&apos;d hold or buy more.</p>
        </div>
        <div>
          <span className={labelCls}>Tax regime</span>
          <Chips<TaxRegime>
            options={[{ value: 'new', label: 'New (default)' }, { value: 'old', label: 'Old' }]}
            value={regime}
            onChange={setRegime}
          />
        </div>
      </div>

      <div className="grid gap-x-8 gap-y-1 md:grid-cols-2">
        <ToggleRow label="I have health insurance" value={health} onChange={setHealth} />
        <ToggleRow label="Someone depends on my income" value={dependents} onChange={setDependents} />
        {dependents && <ToggleRow label="I have term life insurance" value={term} onChange={setTerm} />}
      </div>

      <div className="flex gap-3 justify-end">
        {onCancel && <button type="button" onClick={onCancel} className={ghostBtn}>Cancel</button>}
        <button type="submit" className={primaryBtn}>Save profile</button>
      </div>
    </form>
  );
}

// ─── Section pieces ──────────────────────────────────────────────────────────

function ReadinessCard({ steps }: { steps: ReadinessStep[] }) {
  const current = steps.findIndex(s => s.status !== 'done');
  return (
    <div className={`${cardCls} p-5 space-y-2`}>
      <h3 className="font-semibold text-gray-900 dark:text-white mb-2">
        {current === -1 ? 'All set. You\'re ready to invest with confidence 🎉' : `You're on step ${current + 1} of ${steps.length}: ${steps[current].title}`}
      </h3>
      {steps.map((s, i) => {
        const body = (
          <div className={`flex items-start gap-3 p-3 rounded-xl ${i === current ? 'bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-400' : ''}`}>
            <span className="text-base leading-6">{STATUS_ICON[s.status]}</span>
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900 dark:text-white">{s.title}</p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{s.detail}</p>
            </div>
            {s.link && s.status !== 'done' ? <span className="text-lg font-bold text-gray-400">›</span> : null}
          </div>
        );
        return s.link && s.status !== 'done' ? (
          <Link key={s.id} href={webHref(s.link)} className="block rounded-xl hover:bg-gray-50 dark:hover:bg-white/5">{body}</Link>
        ) : (
          <div key={s.id}>{body}</div>
        );
      })}
    </div>
  );
}

function AllocationRow({ label, actual, target, color }: { label: string; actual: number; target: number; color: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-gray-900 dark:text-white">{label}</span>
        <span className="font-bold text-gray-900 dark:text-white">
          {actual}% <span className="text-xs font-medium text-gray-400">· target {target}%</span>
        </span>
      </div>
      <div className="relative h-2.5 rounded-full bg-gray-100 dark:bg-gray-700">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, actual)}%` }} />
        <div className="absolute -top-[3px] h-4 w-0.5 rounded bg-gray-900 dark:bg-white" style={{ left: `${Math.min(99, target)}%` }} />
      </div>
    </div>
  );
}

function CalendarCard({ ctx }: { ctx: CalendarContext }) {
  const [full, setFull] = useState(false);
  const now = new Date().getMonth() + 1;
  const next = now === 12 ? 1 : now + 1;
  const dated = (m: number) => calendarFor(m, ctx).filter(i => i.months !== 'monthly');
  const monthly = calendarFor(now, ctx).filter(i => i.months === 'monthly');

  return (
    <div className={`${cardCls} p-3 space-y-1`}>
      {monthly.length > 0 && <CalGroup title="🔁 Every month" items={monthly} />}
      <CalGroup title={`📍 ${MONTH_NAMES[now - 1]} (this month)`} items={dated(now)} highlight />
      <CalGroup title={`➡️ ${MONTH_NAMES[next - 1]}`} items={dated(next)} />

      {full && FY_ORDER.filter(m => m !== now && m !== next).map(m => (
        <CalGroup key={m} title={MONTH_NAMES[m - 1]} items={dated(m)} />
      ))}

      <div className="text-center pt-1 pb-2">
        <button onClick={() => setFull(f => !f)} className="text-sm font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">
          {full ? 'Show less' : 'Show the whole financial year'}
        </button>
      </div>
    </div>
  );
}

function CalGroup({ title, items, highlight }: { title: string; items: CalendarItem[]; highlight?: boolean }) {
  return (
    <div className={`space-y-1.5 p-3 rounded-xl ${highlight ? 'bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/20' : ''}`}>
      <p className="text-sm font-bold text-gray-900 dark:text-white">{title}</p>
      {items.length === 0 ? (
        <p className="text-xs text-gray-400">Nothing dated this month. Keep your SIPs running.</p>
      ) : items.map(i => (
        <div key={i.id}>
          <p className="text-sm font-semibold text-gray-900 dark:text-white">• {i.title}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">{i.detail}</p>
        </div>
      ))}
    </div>
  );
}

function LearnCards() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="grid gap-3 md:grid-cols-2 items-start">
      {LEARN.map(l => (
        <div key={l.id} className={cardCls}>
          <button
            type="button"
            aria-expanded={open === l.id}
            onClick={() => setOpen(o => (o === l.id ? null : l.id))}
            className="w-full flex items-center justify-between gap-3 p-4 text-left"
          >
            <span className="text-sm font-semibold text-gray-900 dark:text-white">{l.emoji}  {l.title}</span>
            <span className="text-lg font-bold text-gray-400">{open === l.id ? '−' : '+'}</span>
          </button>
          {open === l.id && <p className="px-4 pb-4 text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{l.body}</p>}
        </div>
      ))}
    </div>
  );
}

// ─── Small building blocks ───────────────────────────────────────────────────

function Section({ n, title }: { n: number; title: string }) {
  return <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3">{n} · {title}</h2>;
}

function EmptyCard({ text, action, href }: { text: string; action: string; href: string }) {
  return (
    <div className={`${cardCls} p-5 space-y-3`}>
      <p className="text-sm text-gray-500 dark:text-gray-400">{text}</p>
      <Link href={href} className={`inline-block ${primaryBtn}`}>{action}</Link>
    </div>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-sm text-gray-900 dark:text-white">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        onClick={() => onChange(!value)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${value ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'}`}
      >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${value ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
}
