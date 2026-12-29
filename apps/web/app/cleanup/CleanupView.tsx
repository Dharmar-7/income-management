'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { cardCls, formatINR, inputCls } from '@/components/ui';
import { bankHex } from '@/app/import/BankChips';
import {
  CLEANUP_KEY,
  ISSUE_LABEL,
  attentionCount,
  fixedMessage,
  isFine,
  undoneMessage,
  visibleGroups,
  type CleanupGroup,
  type CleanupResponse,
  type FixBody,
  type FixResult,
} from '@income/core/cleanup';
import FixNameModal, { type FixTarget } from './FixNameModal';
import { useLooksFine } from './useLooksFine';

interface Category { id: string; name: string; icon: string }

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '';

const tabCls = (on: boolean) =>
  `px-4 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
    on
      ? 'border-indigo-600 bg-indigo-600 text-white'
      : 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
  }`;

// "Fix names & categories": every name in your transactions, with the ones
// that look wrong first. Fix a whole name at once — rename it (or merge it
// into one you already have), re-file it, and remember it for future SMS.
export default function CleanupView() {
  const { getToken } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [tab, setTab] = useState<'attention' | 'all'>('attention');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<FixTarget | null>(null);
  const [openShared, setOpenShared] = useState<string | null>(null); // expanded "UPI Payment"-style group
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null); // group with a one-tap fix running

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: CLEANUP_KEY,
    queryFn: async () => apiFetch<CleanupResponse>('/transactions/cleanup', (await getToken())!),
    staleTime: 5 * 60 * 1000,
  });

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => apiFetch<Category[]>('/transactions/categories', (await getToken())!),
    staleTime: 10 * 60 * 1000,
  });
  const catById = useMemo(() => new Map((categories ?? []).map(x => [x.id, x])), [categories]);

  const groups = useMemo(() => data?.groups ?? [], [data]);
  const { fine, markFine, unmark } = useLooksFine();
  const list = useMemo(() => visibleGroups(groups, tab, query, fine), [groups, tab, query, fine]);
  const flagged = useMemo(() => attentionCount(groups, fine), [groups, fine]);
  const flaggedEntries = useMemo(
    () => groups.filter(g => g.issues.length && !isFine(fine, g)).reduce((n, g) => n + g.count, 0),
    [groups, fine],
  );

  function looksFine(g: CleanupGroup) {
    markFine(g);
    toast.show(`“${g.merchant}” hidden from Needs attention`, {
      actionLabel: 'Undo',
      onAction: () => unmark(g.merchant),
    });
  }

  function refreshAll() {
    queryClient.invalidateQueries({ queryKey: CLEANUP_KEY });
    queryClient.invalidateQueries({ queryKey: ['transactions'] });
    queryClient.invalidateQueries({ queryKey: ['transaction'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['tx-history'] });
  }

  async function undo(res: FixResult) {
    try {
      const r = await apiFetch<{ restored: number; skipped: number }>('/transactions/cleanup/undo', (await getToken())!, {
        method: 'POST',
        body: JSON.stringify(res.undo),
      });
      refreshAll();
      toast.show(undoneMessage(r), { type: 'success' });
    } catch {
      toast.show('Couldn’t undo. Please fix it by hand.', { type: 'error' });
    }
  }

  async function applyFix(body: FixBody) {
    try {
      const res = await apiFetch<FixResult>('/transactions/cleanup/fix', (await getToken())!, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setTarget(null);
      setPicked(new Set());
      refreshAll();
      toast.show(fixedMessage(res), {
        type: 'success',
        durationMs: 8000,
        actionLabel: 'Undo',
        onAction: () => void undo(res),
      });
    } catch (e) {
      toast.show(e instanceof Error && e.message ? e.message : 'Couldn’t fix that. Try again.', { type: 'error' });
      throw e;
    }
  }

  async function applySuggestion(g: CleanupGroup) {
    if (!g.suggestedCategoryId) return;
    setBusy(g.merchant);
    try {
      await applyFix({ merchant: g.merchant, categoryId: g.suggestedCategoryId, remember: true });
    } catch { /* toast already shown */ } finally {
      setBusy(null);
    }
  }

  function openGroup(g: CleanupGroup) {
    if (g.kind === 'generic') {
      setOpenShared(o => (o === g.merchant ? null : g.merchant));
      setPicked(new Set());
      return;
    }
    setTarget({ group: g });
  }

  function togglePick(id: string) {
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function fixPicked(g: CleanupGroup) {
    const rows = (g.rows ?? []).filter(r => picked.has(r.id));
    if (!rows.length) return;
    setTarget({
      group: g,
      ids: rows.map(r => r.id),
      upiIds: [...new Set(rows.map(r => r.upiId).filter((x): x is string => !!x))],
    });
  }

  function renderGroup(g: CleanupGroup) {
    const open = openShared === g.merchant;
    const suggested = g.suggestedCategoryId ? catById.get(g.suggestedCategoryId) : undefined;
    const pickedHere = (g.rows ?? []).filter(r => picked.has(r.id)).length;
    return (
      <div key={g.merchant} className={`${cardCls} p-4`} data-testid="cleanup-group">
        <button
          type="button"
          onClick={() => openGroup(g)}
          className="w-full text-left"
          aria-label={`${g.merchant}, ${g.count} entries. ${g.kind === 'generic' ? 'Show entries' : 'Fix'}`}
        >
          <div className="flex items-center gap-3">
            <p className="flex-1 truncate font-bold text-gray-900 dark:text-white">{g.merchant}</p>
            <p className="font-bold text-sm text-gray-900 dark:text-white">{formatINR(g.total)}</p>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {g.count} entr{g.count === 1 ? 'y' : 'ies'}{g.lastDate ? ` · last ${shortDate(g.lastDate)}` : ''}
            {g.kind === 'generic' ? ' · shared by different payees' : ''}
          </p>
          {g.issues.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {g.issues.map(i => (
                <span key={i} className="px-2 py-0.5 rounded-full text-xs font-semibold border border-amber-400 text-gray-800 dark:text-gray-100 bg-amber-50 dark:bg-amber-500/10">
                  {ISSUE_LABEL[i]}
                </span>
              ))}
            </div>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 line-clamp-2">
            {g.categories.map(x => `${x.icon ?? '📦'} ${x.name ?? 'Uncategorized'}${g.categories.length > 1 ? ` ${x.count}` : ''}`).join('  ·  ')}
          </p>
          <p className="text-xs font-bold text-indigo-600 dark:text-indigo-300 mt-2">
            {g.kind === 'generic' ? (open ? 'Hide entries ▲' : 'Pick entries to fix ▼') : 'Click to fix ›'}
          </p>
        </button>

        {suggested && g.kind !== 'generic' && (
          <div className="flex items-center gap-3 mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
            <p className="flex-1 truncate text-sm text-gray-800 dark:text-gray-100">✨ Looks like {suggested.icon} {suggested.name}</p>
            <button
              type="button"
              onClick={() => applySuggestion(g)}
              disabled={busy === g.merchant}
              aria-label={`File ${g.merchant} under ${suggested.name}`}
              className="rounded-full bg-indigo-600 px-4 py-1 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {busy === g.merchant ? '…' : 'Use'}
            </button>
          </div>
        )}

        {g.issues.length > 0 && g.kind !== 'generic' && (
          <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
            {isFine(fine, g) ? (
              <>
                <span className="text-xs text-gray-500 dark:text-gray-400">✓ You marked this as fine</span>
                <button type="button" onClick={() => unmark(g.merchant)} className="text-xs font-bold text-indigo-600 dark:text-indigo-300 hover:underline">
                  Show in Needs attention
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => looksFine(g)}
                aria-label={`${g.merchant} looks fine, hide it`}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-300 hover:underline"
              >
                👍 Looks fine as it is
              </button>
            )}
          </div>
        )}

        {open && (
          <div className="mt-3 pt-2 border-t border-gray-100 dark:border-white/10">
            {(g.rows ?? []).map(r => {
              const on = picked.has(r.id);
              const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
              return (
                <label key={r.id} className="flex items-center gap-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => togglePick(r.id)}
                    className="h-4 w-4 accent-indigo-600"
                    aria-label={`${shortDate(r.date)} ${formatINR(r.amount)}`}
                  />
                  {r.bank && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: bankHex(r.bank.color) }} aria-hidden />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-gray-800 dark:text-gray-100">
                      {shortDate(r.date)} · {formatINR(r.amount)}{cat ? ` · ${cat.icon}` : ''}
                    </span>
                    {(r.description || r.upiId) && (
                      <span className="block truncate text-xs text-gray-500 dark:text-gray-400">💬 {r.description || r.upiId}</span>
                    )}
                  </span>
                </label>
              );
            })}
            {g.count > (g.rows?.length ?? 0) && (
              <p className="text-xs text-gray-400 mt-1">Showing the newest {g.rows?.length}. Fix these and the older ones show next.</p>
            )}
            <button
              type="button"
              disabled={!pickedHere}
              onClick={() => fixPicked(g)}
              className="w-full mt-3 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-45"
            >
              {pickedHere ? `Fix ${pickedHere} selected` : 'Tick the entries that are the same payee'}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <Link href="/transactions" className="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white">
          ← Transactions
        </Link>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mt-2">🧹 Fix names & categories</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-1">
          {data
            ? flagged
              ? `${flagged} name${flagged === 1 ? '' : 's'} need a look (${flaggedEntries} entries)`
              : 'All names look good ✓'
            : 'Finding names that look wrong…'}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {([['attention', `Needs attention${data ? ` · ${flagged}` : ''}`], ['all', 'All names']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={tabCls(tab === k)}>
            {label}
          </button>
        ))}
      </div>

      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search a name or UPI ID…"
        aria-label="Search names"
        className={inputCls}
      />

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={`${cardCls} p-4 animate-pulse space-y-2`}>
              <div className="h-4 bg-gray-100 dark:bg-gray-700 rounded w-40" />
              <div className="h-3 bg-gray-100 dark:bg-gray-700 rounded w-24" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="text-center py-12 space-y-2">
          <p className="text-sm text-gray-500 dark:text-gray-400">Couldn’t load your names.</p>
          <button type="button" onClick={() => refetch()} className="text-sm font-bold text-indigo-600">Try again</button>
        </div>
      ) : (
        <div className="space-y-3">
          {tab === 'all' && !query && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Tip: rename a name to one you already have to merge them (e.g. “SWIGGY LTD” → “Swiggy”).
            </p>
          )}
          {list.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-4xl">{query ? '🔍' : '✨'}</p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-2">
                {query ? 'No names match that.' : tab === 'attention' ? 'Nothing needs fixing right now.' : 'No transactions yet.'}
              </p>
            </div>
          ) : (
            list.map(renderGroup)
          )}
        </div>
      )}

      {target && (
        <FixNameModal
          key={`${target.group.merchant}|${(target.ids ?? []).join(',')}`}
          target={target}
          categories={categories ?? []}
          allGroups={groups}
          onClose={() => setTarget(null)}
          onSave={applyFix}
        />
      )}
    </div>
  );
}
