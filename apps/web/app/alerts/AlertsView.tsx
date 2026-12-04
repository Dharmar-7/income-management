'use client';

import { useAuth } from '@clerk/nextjs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { PageHeader, cardCls } from '@/components/ui';

// Alert settings — the same switches as the phone's More → System → 🔔 Alerts.
// They're saved on your account (GET/PATCH /notifications/prefs), so a change
// here changes what your phone receives. Alerts themselves are push
// notifications to the phone app; the website doesn't send any.

export interface NotifPrefs {
  notifyJobs: boolean;
  notifyNews: boolean;
  newsCategories: string[]; // subset of markets/tech/science; [] = all
  notifyBills: boolean;
  notifyBudgets: boolean;
  quietOvernight: boolean;
}

const QUERY_KEY = ['notifPrefs'];

export const NEWS_CATS = [
  { key: 'markets', label: 'Markets & Business', icon: '📈' },
  { key: 'tech', label: 'Tech', icon: '💻' },
  { key: 'science', label: 'Science', icon: '🔬' },
];

// Toggling a category: picking all (or none) is stored as [] = "all".
export function nextCategories(current: string[], key: string): string[] {
  const selected = new Set(current.length ? current : NEWS_CATS.map(c => c.key));
  if (selected.has(key)) selected.delete(key);
  else selected.add(key);
  const arr = NEWS_CATS.map(c => c.key).filter(k => selected.has(k));
  return arr.length === NEWS_CATS.length || arr.length === 0 ? [] : arr;
}

function usePrefs() {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();

  const query = useQuery<NotifPrefs>({
    queryKey: QUERY_KEY,
    queryFn: async () => apiFetch<NotifPrefs>('/notifications/prefs', (await getToken())!),
    staleTime: 5 * 60_000,
  });

  // Optimistic: flip at once, roll back if the save fails.
  async function update(patch: Partial<NotifPrefs>) {
    await qc.cancelQueries({ queryKey: QUERY_KEY });
    const prev = qc.getQueryData<NotifPrefs>(QUERY_KEY);
    if (prev) qc.setQueryData(QUERY_KEY, { ...prev, ...patch });
    try {
      const saved = await apiFetch<NotifPrefs>('/notifications/prefs', (await getToken())!, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      qc.setQueryData(QUERY_KEY, saved);
    } catch {
      if (prev) qc.setQueryData(QUERY_KEY, prev);
      toast.show('Couldn’t save that. Please try again.', { type: 'error' });
    }
  }

  return { prefs: query.data, loading: query.isLoading, error: query.isError, refetch: query.refetch, update };
}

function Switch({ id, on, onChange }: { id: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={id}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
        on ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'
      }`}
    >
      <span aria-hidden className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  );
}

function Row({ id, title, sub, on, onChange, children }: {
  id: string; title: string; sub: string; on: boolean; onChange: (v: boolean) => void; children?: React.ReactNode;
}) {
  return (
    <section className={`${cardCls} p-5`}>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <h2 id={id} className="font-semibold text-gray-900 dark:text-white">{title}</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{sub}</p>
        </div>
        <Switch id={id} on={on} onChange={onChange} />
      </div>
      {children}
    </section>
  );
}

export default function AlertsView() {
  const { prefs, loading, error, refetch, update } = usePrefs();
  const selected = new Set(prefs?.newsCategories?.length ? prefs.newsCategories : NEWS_CATS.map(c => c.key));

  return (
    <div className="space-y-4">
      <PageHeader
        title="🔔 Alerts"
        subtitle="Choose what Velora sends to your phone. These settings are saved on your account, so they apply to the phone app too."
      />

      {loading && !prefs ? (
        <div className="space-y-3" aria-label="Loading">
          {[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl bg-gray-100 dark:bg-white/5 animate-pulse" />)}
        </div>
      ) : error && !prefs ? (
        <div className={`${cardCls} p-5 text-sm text-gray-600 dark:text-gray-300`} role="alert">
          Couldn’t load your alert settings.{' '}
          <button type="button" onClick={() => refetch()} className="font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Try again</button>
        </div>
      ) : (
        <>
          <Row
            id="alert-jobs" title="💼 Job alerts"
            sub="A notification when new jobs match one of the searches you saved in the phone app. Checked hourly."
            on={prefs?.notifyJobs ?? true} onChange={v => update({ notifyJobs: v })}
          />
          <Row
            id="alert-news" title="🗞️ News briefing"
            sub="A morning and evening digest of the top headlines, not a buzz per story."
            on={prefs?.notifyNews ?? false} onChange={v => update({ notifyNews: v })}
          >
            {prefs?.notifyNews && (
              <div className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">Include</p>
                <div className="flex flex-wrap gap-2">
                  {NEWS_CATS.map(cat => {
                    const on = selected.has(cat.key);
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => update({ newsCategories: nextCategories(prefs.newsCategories ?? [], cat.key) })}
                        className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                          on
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'border-gray-200 dark:border-white/10 text-gray-500 dark:text-gray-400 hover:border-indigo-300'
                        }`}
                      >
                        {cat.icon} {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Row>
          <Row
            id="alert-bills" title="🔔 Bill & EMI reminders"
            sub="A heads-up when a recurring bill or loan EMI is due in the next couple of days."
            on={prefs?.notifyBills ?? true} onChange={v => update({ notifyBills: v })}
          />
          <Row
            id="alert-budgets" title="🎯 Budget warnings"
            sub="A nudge when a category reaches 80% and again at 100% of its monthly budget."
            on={prefs?.notifyBudgets ?? true} onChange={v => update({ notifyBudgets: v })}
          />
          <Row
            id="alert-quiet" title="🌙 Quiet hours"
            sub="Hold job and watchlist alerts overnight (10pm–7am). They arrive in the morning."
            on={prefs?.quietOvernight ?? false} onChange={v => update({ quietOvernight: v })}
          />
          <p className="text-xs text-gray-400 dark:text-gray-500 leading-relaxed px-1">
            Alerts arrive as notifications in the Velora Android app; the website doesn’t send any. Allow
            notifications for Velora on your phone, and keep it exempt from battery optimisation so they arrive on time.
          </p>
        </>
      )}
    </div>
  );
}
