'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { useToast } from '@/context/ToastContext';
import { ConfirmDialog, Modal, ghostBtn, inputCls, primaryBtn, type ConfirmData } from '@/components/ui';
import { BANK_PALETTE, bankHex } from '@/app/import/BankChips';

export interface BankStat {
  id: string;
  name: string;
  color: string;
  transactionCount?: number;
  lastTransactionAt?: string | null;
}

// Add, rename / recolour and delete banks. Deleting a bank keeps its
// transactions — they just lose the bank tag.
export default function BankManager({ onClose }: { onClose: () => void }) {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: banks } = useQuery<BankStat[]>({
    queryKey: ['banks'],
    queryFn: async () => apiFetch('/banks', (await getToken())!),
    staleTime: 60 * 1000,
  });

  // editing: a bank id, 'new', or null
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(BANK_PALETTE[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmData | null>(null);

  function refresh() {
    qc.invalidateQueries({ queryKey: ['banks'] });
    qc.invalidateQueries({ queryKey: ['transactions'] });
    qc.invalidateQueries({ queryKey: ['transaction'] });
  }

  function startEdit(b: BankStat | null) {
    setEditing(b ? b.id : 'new');
    setName(b?.name ?? '');
    setColor(b ? bankHex(b.color) : BANK_PALETTE[0]);
    setError(null);
  }

  async function save() {
    if (!name.trim() || saving || !editing) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      const isNew = editing === 'new';
      await apiFetch(isNew ? '/banks' : `/banks/${editing}`, token!, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify({ name: name.trim(), color }),
      });
      refresh();
      toast.show(isNew ? `Added ${name.trim()}` : 'Bank updated', { type: 'success' });
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not save the bank.');
    } finally {
      setSaving(false);
    }
  }

  function askDelete(b: BankStat) {
    const n = b.transactionCount ?? 0;
    setConfirm({
      title: `Delete ${b.name}?`,
      icon: '🏦',
      message: n
        ? `Its ${n} transaction${n === 1 ? '' : 's'} stay — they just won’t be tagged with a bank any more.`
        : 'No transactions use this bank.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await apiFetch(`/banks/${b.id}`, (await getToken())!, { method: 'DELETE' });
          refresh();
          toast.show(`${b.name} deleted`, { type: 'success' });
        } catch (e) {
          toast.show(e instanceof Error && e.message ? e.message : 'Could not delete the bank.', { type: 'error' });
        }
      },
    });
  }

  const form = (
    <div className="space-y-3 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-gray-800/60 p-3">
      <input
        className={inputCls}
        aria-label="Bank name"
        placeholder="Bank name (e.g. IOB, TMB)"
        maxLength={60}
        value={name}
        autoFocus
        onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } }}
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Bank colour">
        {BANK_PALETTE.map(hex => (
          <button
            key={hex}
            type="button"
            aria-label={`Colour ${hex}`}
            aria-pressed={color === hex}
            onClick={() => setColor(hex)}
            className={`h-7 w-7 rounded-full border-[3px] ${color === hex ? 'border-gray-900 dark:border-white' : 'border-transparent'}`}
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
      {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setEditing(null)} disabled={saving} className={`flex-1 ${ghostBtn}`}>Cancel</button>
        <button type="button" onClick={save} disabled={saving || !name.trim()} className={`flex-1 ${primaryBtn}`}>
          {saving ? 'Saving…' : editing === 'new' ? 'Add bank' : 'Save'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <Modal title="🏦 Your banks" subtitle="Tag transactions with a bank to see each one in its colour." onClose={onClose}>
        <div className="space-y-2">
          {(banks ?? []).length === 0 && editing !== 'new' && (
            <p className="text-sm text-gray-500 dark:text-gray-400">No banks yet.</p>
          )}
          {(banks ?? []).map(b => (
            editing === b.id ? <div key={b.id}>{form}</div> : (
              <div key={b.id} className="flex items-center gap-3 rounded-xl border border-gray-100 dark:border-white/10 px-3 py-2.5">
                <span className="h-3 w-3 rounded-full flex-shrink-0" style={{ backgroundColor: bankHex(b.color) }} aria-hidden />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-gray-900 dark:text-white truncate">{b.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {b.transactionCount ?? 0} transaction{b.transactionCount === 1 ? '' : 's'}
                  </p>
                </div>
                <button type="button" onClick={() => startEdit(b)} aria-label={`Edit ${b.name}`}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Edit</button>
                <button type="button" onClick={() => askDelete(b)} aria-label={`Delete ${b.name}`}
                  className="text-xs font-semibold text-rose-500 hover:underline">Delete</button>
              </div>
            )
          ))}
          {editing === 'new' ? form : (
            <button type="button" onClick={() => startEdit(null)}
              className="w-full rounded-xl border border-dashed border-violet-300 dark:border-violet-500/50 py-2.5 text-sm font-semibold text-violet-600 dark:text-violet-300">
              ＋ Add a bank
            </button>
          )}
        </div>
      </Modal>
      {confirm && <ConfirmDialog data={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}
