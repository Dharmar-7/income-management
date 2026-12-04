'use client';

import { FormEvent, useState } from 'react';
import {
  useSafetyNet, useEmergencyFund, useEssentialOverrides, useTrimmed, formatINR, formatMonths,
} from '@/lib/safetyNet';
import FirstWeekChecklist from '@/components/FirstWeekChecklist';
import { runwayTone } from '@/components/runwayTone';
import { cardCls, ghostBtn, inputCls, PageHeader, primaryBtn } from '@/components/ui';

// Web version of the phone's Safety Net screen: runway = emergency fund ÷
// essential monthly spend. The fund and the essential/optional split are set
// per browser (same keys as the phone); the maths is shared (@income/core).

export default function SafetyNetManager() {
  const sn = useSafetyNet();
  const { setFund } = useEmergencyFund();
  const { setEssential } = useEssentialOverrides();
  const { trimmed, toggleTrim } = useTrimmed();
  const trimmedSet = new Set(trimmed);

  const [editingFund, setEditingFund] = useState(false);
  const [draft, setDraft] = useState('');

  function startEdit() {
    setDraft(String(Math.round(sn.fund || sn.suggestedFund || 0)));
    setEditingFund(true);
  }
  function saveFund(e?: FormEvent) {
    e?.preventDefault();
    const n = Number(draft.replace(/[^0-9.]/g, ''));
    setFund(isFinite(n) && n > 0 ? n : null);
    setEditingFund(false);
  }
  function resetToEstimate() {
    setFund(null);
    setEditingFund(false);
  }

  const months = sn.survivalMonths;
  const tone = runwayTone(months);
  const verdict =
    months == null ? 'Add your fund + a little spending history to see this'
      : months >= 6 ? 'You’re well cushioned — 6+ months of essentials covered.'
        : months >= 3 ? 'A decent buffer. Aim for 6 months to feel safe.'
          : 'This is thin. Building even one more month makes a real difference.';

  const trimActive = trimmed.length > 0;
  const commitments = sn.emiMonthly + sn.essentialRecurringMonthly;

  return (
    <>
      <PageHeader
        title="🛟 Safety Net"
        subtitle="If your income stopped today, how long could you keep the lights on? This is your runway — and how to stretch it."
        action={
          <button onClick={() => sn.refetch()} disabled={sn.refreshing} className={ghostBtn}>
            {sn.refreshing ? 'Refreshing…' : '↻ Refresh'}
          </button>
        }
      />

      {sn.error && (
        <div className={`${cardCls} border-rose-300 dark:border-rose-500/50 p-4 mb-6 flex items-center justify-between`}>
          <p className="text-sm text-gray-900 dark:text-white">Couldn’t load your numbers.</p>
          <button onClick={() => sn.refetch()} className="text-sm font-bold text-indigo-600 dark:text-indigo-300">Retry</button>
        </div>
      )}

      {sn.loading && <p className="text-gray-400 text-sm mb-4">Loading…</p>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* ── Left: runway, fund, fixed commitments ── */}
        <div className="space-y-6">
          <section className={`${cardCls} p-6 space-y-3`} aria-label="Runway on essentials">
            <p className="text-sm font-semibold text-gray-500 dark:text-gray-400">Runway on essentials</p>
            <p className={`text-5xl font-extrabold tracking-tight ${tone.text}`} data-testid="runway-months">{formatMonths(months)}</p>
            <div className="h-2.5 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${tone.bar}`} style={{ width: `${tone.pct}%` }} />
            </div>
            <p className={`text-sm font-bold ${tone.text}`}>{verdict}</p>
            {sn.currentMonths != null && (
              <p className="text-sm text-gray-400">Keeping everything as you spend now: {formatMonths(sn.currentMonths)}</p>
            )}
          </section>

          <section className={`${cardCls} p-6 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-gray-900 dark:text-white">💰 Emergency fund</h2>
              {!editingFund && (
                <button onClick={startEdit} className="text-sm font-bold text-indigo-600 dark:text-indigo-300 hover:underline">Edit</button>
              )}
            </div>

            {editingFund ? (
              <form onSubmit={saveFund} className="space-y-3">
                <input
                  className={`${inputCls} text-lg font-bold`}
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  inputMode="decimal"
                  placeholder="What could you actually live on?"
                  aria-label="Emergency fund"
                  autoFocus
                />
                <div className="flex gap-3 items-center flex-wrap">
                  <button type="submit" className={primaryBtn}>Save</button>
                  <button type="button" onClick={resetToEstimate} className="text-sm font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700">
                    Use estimate ({formatINR(sn.suggestedFund)})
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <p className="text-3xl font-extrabold text-gray-900 dark:text-white" data-testid="fund-amount">{formatINR(sn.fund)}</p>
                <p className="text-xs font-bold text-indigo-600 dark:text-indigo-300 mt-0.5">{sn.fundIsCustom ? 'Your number' : 'Smart estimate'}</p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
                  Cash in hand {formatINR(sn.cashInHand)} · Liquid investments {formatINR(sn.liquidInvestments)}
                </p>
              </div>
            )}
            <p className="text-xs italic text-gray-400 leading-relaxed">
              The app can’t see your bank balances — only you know what you could truly live on. Set that number
              here; it stays in this browser.
            </p>
          </section>

          {commitments > 0 && (
            <section className={`${cardCls} p-6 space-y-2`}>
              <h2 className="font-bold text-gray-900 dark:text-white mb-1">🔒 Fixed monthly commitments</h2>
              {sn.emiMonthly > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500 dark:text-gray-400">Loan EMIs</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatINR(sn.emiMonthly)}</span>
                </div>
              )}
              {sn.essentialRecurringMonthly > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500 dark:text-gray-400">Essential bills & subscriptions</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatINR(sn.essentialRecurringMonthly)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-gray-100 dark:border-white/10 pt-2 mt-1">
                <span className="text-sm font-bold text-gray-900 dark:text-white">Must cover each month</span>
                <span className="font-extrabold text-gray-900 dark:text-white" data-testid="commitments-total">{formatINR(commitments)}</span>
              </div>
              <p className="text-xs italic text-gray-400 leading-relaxed">
                These are already part of your spending above — shown so you know the minimum you can’t skip.
              </p>
            </section>
          )}
        </div>

        {/* ── Right: where the money goes, trim levers ── */}
        <div className="space-y-6">
          {sn.hasData && (
            <section className={`${cardCls} p-6 space-y-3`}>
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-gray-900 dark:text-white">📊 Where your money goes</h2>
                <span className="text-xs text-gray-400">avg / mo · {sn.monthsAveraged} mo</span>
              </div>

              <div className="grid grid-cols-2 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-white/5 py-3 divide-x divide-gray-200 dark:divide-white/10">
                <div className="text-center">
                  <p className="text-lg font-extrabold text-gray-900 dark:text-white" data-testid="essential-monthly">{formatINR(sn.essentialMonthly)}</p>
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Essential</p>
                </div>
                <div className="text-center">
                  <p className="text-lg font-extrabold text-gray-500 dark:text-gray-400" data-testid="optional-monthly">{formatINR(sn.optionalMonthly)}</p>
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Optional</p>
                </div>
              </div>

              <p className="text-xs text-gray-400">Click a category to change whether it’s essential.</p>

              <ul className="divide-y divide-gray-50 dark:divide-white/5">
                {sn.categories.map(cat => (
                  <li key={cat.name}>
                    <button
                      onClick={() => setEssential(cat.name, !cat.essential)}
                      aria-label={`${cat.name}: ${cat.essential ? 'Essential' : 'Optional'}. Click to mark ${cat.essential ? 'optional' : 'essential'}`}
                      className="w-full flex items-center gap-3 py-2 px-1 rounded-lg text-left hover:bg-gray-50 dark:hover:bg-white/5"
                    >
                      <span className="text-base">{cat.icon}</span>
                      <span className="flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">{cat.name}</span>
                      <span className="text-sm font-semibold text-gray-500 dark:text-gray-400">{formatINR(cat.avgMonthly)}</span>
                      <Tag essential={cat.essential} label={cat.essential ? 'Essential' : 'Optional'} />
                    </button>
                  </li>
                ))}
                {sn.uncategorizedMonthly > 0 && (
                  <li className="flex items-center gap-3 py-2 px-1">
                    <span className="text-base">❓</span>
                    <span className="flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">Uncategorised</span>
                    <span className="text-sm font-semibold text-gray-500 dark:text-gray-400">{formatINR(sn.uncategorizedMonthly)}</span>
                    <Tag essential label="Counted" />
                  </li>
                )}
              </ul>
            </section>
          )}

          {sn.trimItems.length > 0 && (
            <section className={`${cardCls} p-6 space-y-3`}>
              <h2 className="font-bold text-gray-900 dark:text-white">✂️ Trim to extend your runway</h2>
              <p className="text-xs text-gray-400">Tick what you’d actually cut. It’s a what-if — nothing is changed for real.</p>

              {trimActive && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-3 text-sm font-semibold text-gray-900 dark:text-white" data-testid="trim-banner">
                  Cutting these → <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{formatMonths(sn.trimmedMonths)}</span>
                  {sn.currentMonths != null && (
                    <span className="text-xs font-medium text-gray-400"> (was {formatMonths(sn.currentMonths)})</span>
                  )}
                </div>
              )}

              <ul>
                {sn.trimItems.map(item => {
                  const cut = trimmedSet.has(item.id);
                  return (
                    <li key={item.id}>
                      <label className="flex items-center gap-3 py-2 px-1 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={cut}
                          onChange={() => toggleTrim(item.id)}
                          aria-label={`Cut ${item.label}`}
                        />
                        <span
                          aria-hidden
                          className={`w-6 h-6 shrink-0 rounded-full border-2 flex items-center justify-center text-xs font-black text-white peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 ${
                            cut ? 'bg-emerald-500 border-emerald-500' : 'border-gray-300 dark:border-gray-600'
                          }`}
                        >
                          {cut && '✓'}
                        </span>
                        <span className="text-base">{item.icon}</span>
                        <span className={`flex-1 truncate text-sm font-medium ${cut ? 'text-gray-400 line-through' : 'text-gray-900 dark:text-white'}`}>{item.label}</span>
                        <span className={`text-sm font-semibold ${cut ? 'text-gray-400 line-through' : 'text-gray-500 dark:text-gray-400'}`}>{formatINR(item.monthly)}/mo</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>

      {/* First-week action plan — what to actually do, in order */}
      <div className="mt-6">
        <FirstWeekChecklist />
      </div>

      <p className="text-xs italic text-gray-400 leading-relaxed mt-6">
        A guide, not a guarantee. Runway = your emergency fund ÷ average essential spend. Keep your
        transactions up to date for the sharpest picture.
      </p>
    </>
  );
}

function Tag({ essential, label }: { essential: boolean; label: string }) {
  return (
    <span
      className={`min-w-20 text-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
        essential
          ? 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-500/10 dark:border-emerald-500/40 dark:text-emerald-300'
          : 'bg-gray-50 border-gray-200 text-gray-500 dark:bg-white/5 dark:border-white/10 dark:text-gray-400'
      }`}
    >
      {label}
    </span>
  );
}
