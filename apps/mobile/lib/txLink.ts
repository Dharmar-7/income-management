import { router } from 'expo-router';
import { dayKey } from '@income/core/txView';

// Deep links into the Transactions screen with filters pre-applied. The
// Transactions screen reads these route params (see app/(tabs)/transactions.tsx).

export type TxLinkType = 'DEBIT' | 'CREDIT' | 'REFUND' | 'INVESTMENT' | 'TRANSFER';
export type TxLinkPeriod = 'all' | 'this-month' | 'last-month' | 'last-3' | 'this-year' | 'custom';

export interface TxLinkParams {
  categoryId?: string;
  type?: TxLinkType;
  bankId?: string;
  period?: TxLinkPeriod;
  from?: string; // YYYY-MM-DD (local)
  to?: string;   // YYYY-MM-DD (local)
}

export function openTransactions(params: TxLinkParams) {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v) clean[k] = v;
  router.push({ pathname: '/(tabs)/transactions', params: clean });
}

/** Period params for one calendar month (`month` is 1–12). The current month
 *  maps to 'this-month'; any other month to a custom first→last-day range. */
export function monthPeriod(year: number, month: number): Pick<TxLinkParams, 'period' | 'from' | 'to'> {
  const now = new Date();
  if (year === now.getFullYear() && month === now.getMonth() + 1) return { period: 'this-month' };
  return {
    period: 'custom',
    from: dayKey(new Date(year, month - 1, 1)),
    to: dayKey(new Date(year, month, 0)),
  };
}
