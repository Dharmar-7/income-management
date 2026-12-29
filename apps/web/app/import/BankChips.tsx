'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { ghostBtn, inputCls, primaryBtn } from '@/components/ui';

// Web version of the phone's BankPickerField, as pill chips: "None", one chip
// per bank (in its colour), and "+ New" to add a bank inline. One bank tags the
// whole imported batch.

export interface Bank { id: string; name: string; color: string }

// Same palette as the phone (apps/mobile/lib/bankColors.ts). Banks store a hex
// colour; very old ones store a named key, resolved here.
export const BANK_PALETTE = [
  '#6366f1', '#7c3aed', '#8b5cf6', '#ec4899', '#f43f5e', '#ef4444',
  '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981',
  '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#64748b', '#334155',
];
const LEGACY: Record<string, string> = {
  indigo: '#6366f1', green: '#22c55e', orange: '#f97316',
  teal: '#14b8a6', violet: '#7c3aed', danger: '#ef4444',
};
export function bankHex(value?: string | null) {
  const raw = (value ?? '').trim();
  return raw.startsWith('#') ? raw : (LEGACY[raw] ?? '#6366f1');
}

const chip = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border transition-colors disabled:opacity-60';
const chipOff = 'border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700';

export default function BankChips({ value, onChange, disabled, label = 'Bank for this import' }: {
  value: string | null; onChange: (id: string | null) => void; disabled?: boolean;
  label?: string; // accessible name of the chip group (other forms reuse this)
}) {
  const { getToken } = useAuth();
  const qc = useQueryClient();
  const { data: banks } = useQuery<Bank[]>({
    queryKey: ['banks'],
    queryFn: async () => apiFetch('/banks', (await getToken())!),
    staleTime: 60 * 1000,
  });

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(BANK_PALETTE[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      const bank = await apiFetch<Bank>('/banks', token!, {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), color }),
      });
      await qc.invalidateQueries({ queryKey: ['banks'] });
      onChange(bank.id);
      setCreating(false);
      setName('');
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not add the bank.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!value}
          onClick={() => onChange(null)}
          className={`${chip} ${!value
            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
            : chipOff}`}
        >
          None
        </button>
        {(banks ?? []).map(b => {
          const hex = bankHex(b.color);
          const on = value === b.id;
          return (
            <button
              key={b.id}
              type="button"
              disabled={disabled}
              aria-pressed={on}
              onClick={() => onChange(b.id)}
              className={`${chip} ${on ? 'font-semibold text-gray-900 dark:text-white' : chipOff}`}
              style={on ? { borderColor: hex, backgroundColor: `${hex}2e` } : undefined}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: hex }} aria-hidden />
              {b.name}
            </button>
          );
        })}
        {!creating && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => { setCreating(true); setError(null); }}
            className={`${chip} border-dashed border-violet-300 text-violet-600 dark:border-violet-500/50 dark:text-violet-300 font-semibold`}
          >
            ＋ New
          </button>
        )}
      </div>

      {creating && (
        <div className="mt-3 space-y-3 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50 dark:bg-gray-800/60 p-3">
          <input
            className={inputCls}
            aria-label="Bank name"
            placeholder="Bank name (e.g. IOB, TMB)"
            maxLength={60}
            value={name}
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
            <button type="button" onClick={() => { setCreating(false); setName(''); }} disabled={saving} className={`flex-1 ${ghostBtn}`}>
              Cancel
            </button>
            <button type="button" onClick={save} disabled={saving || !name.trim()} className={`flex-1 ${primaryBtn}`}>
              {saving ? 'Adding…' : 'Add bank'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
