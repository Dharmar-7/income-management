'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@clerk/nextjs';
import { apiFetch } from '@/lib/api';
import { Modal } from '@/components/ui';
import { bankHex } from '@/app/import/BankChips';

interface AskBank { id: string; name: string; color: string; lastTransactionAt?: string | null }

// "Which bank?" — shown when saving a transaction (or a statement import) with
// no bank picked, because a forgotten bank otherwise means editing every row
// afterwards. One click on a bank saves with it; "Save without a bank" keeps
// the old behaviour; Go back / Esc returns to the form. Same as the phone.
export default function BankAskDialog({
  count = 1, onPick, onSkip, onCancel, title, message, skipLabel,
}: {
  count?: number;
  onPick: (bankId: string) => void;
  onSkip: () => void;
  onCancel: () => void;
  title?: string;
  message?: string;
  skipLabel?: string;
}) {
  const { getToken } = useAuth();
  const { data: banks, isLoading } = useQuery<AskBank[]>({
    queryKey: ['banks'],
    queryFn: async () => apiFetch('/banks', (await getToken())!),
    staleTime: 60 * 1000,
  });
  // Most recently used first — usually the right one.
  const sorted = useMemo(
    () => [...(banks ?? [])].sort((a, b) => (b.lastTransactionAt ?? '').localeCompare(a.lastTransactionAt ?? '')),
    [banks],
  );
  const what = count === 1 ? 'this transaction' : `these ${count} transactions`;

  return (
    <Modal title={`🏦 ${title ?? 'Which bank?'}`} onClose={onCancel}>
      <p className="text-sm text-gray-600 dark:text-gray-300">
        {isLoading ? 'Loading your banks…'
          : sorted.length ? (message ?? `You haven’t picked a bank for ${what}. Click one to save with it.`)
          : 'You haven’t added any banks yet. Go back and use “+ New” in the Bank field to add one, or save without.'}
      </p>
      {sorted.length > 0 && (
        <div className="grid gap-2 max-h-72 overflow-y-auto" role="group" aria-label="Banks">
          {sorted.map(b => {
            const hex = bankHex(b.color);
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => onPick(b.id)}
                className="flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left font-semibold text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700"
                style={{ borderColor: hex }}
              >
                <span className="h-3 w-3 rounded-full flex-shrink-0" style={{ backgroundColor: hex }} aria-hidden />
                {b.name}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onSkip}
          className="flex-1 rounded-xl border border-gray-200 dark:border-gray-600 px-4 py-2.5 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
        >
          {skipLabel ?? 'Save without a bank'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
        >
          Go back
        </button>
      </div>
    </Modal>
  );
}
