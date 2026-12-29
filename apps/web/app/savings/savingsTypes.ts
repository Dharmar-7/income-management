// Shared types + constants for the web Savings page and its modals.

export type SavingType =
  | 'POST_OFFICE' | 'FIXED_DEPOSIT' | 'RECURRING_DEPOSIT'
  | 'STOCKS' | 'MUTUAL_FUNDS' | 'GOLD' | 'EPF' | 'NPS' | 'OTHER';

export interface Platform {
  id: string;
  name: string;
  totalAdded: number;
  note: string | null;
  totalInvested: number;
  totalCurrentValue: number;
  balance: number;
}

export interface Saving {
  id: string;
  name: string;
  type: SavingType;
  investedAmount: number;
  charges: number;
  currentValue: number;
  sipAmount?: number | null;
  netCost: number;
  gainLoss: number;
  gainPercent: number;
  startDate: string;
  maturityDate: string | null;
  note: string | null;
  platform: { id: string; name: string } | null;
}

export const SAVING_TYPE_OPTIONS: { value: SavingType; label: string; icon: string }[] = [
  { value: 'POST_OFFICE',       label: 'Post Office (PPF/NSC/MIS)', icon: '📮' },
  { value: 'FIXED_DEPOSIT',     label: 'Fixed Deposit',              icon: '🏦' },
  { value: 'RECURRING_DEPOSIT', label: 'Recurring Deposit',          icon: '📅' },
  { value: 'MUTUAL_FUNDS',      label: 'Mutual Funds / SIP',         icon: '📈' },
  { value: 'STOCKS',            label: 'Stocks',                      icon: '💹' },
  { value: 'GOLD',              label: 'Gold / SGB / ETF',            icon: '🥇' },
  { value: 'EPF',               label: 'EPF',                         icon: '🏢' },
  { value: 'NPS',               label: 'NPS',                         icon: '🛡️' },
  { value: 'OTHER',             label: 'Other',                       icon: '📦' },
];

export function typeLabel(type: SavingType) {
  return SAVING_TYPE_OPTIONS.find(o => o.value === type) ?? { label: type, icon: '📦' };
}

// Label for the monthly-contribution field, by investment type.
export function sipLabel(type: SavingType) {
  return type === 'MUTUAL_FUNDS' ? 'Monthly SIP (₹)'
    : type === 'RECURRING_DEPOSIT' ? 'Monthly Deposit (₹)'
    : 'Monthly Contribution (₹)';
}
