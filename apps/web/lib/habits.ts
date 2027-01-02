// Shared habit types + helpers for the web Habits page and the dashboard card.
// Mirrors apps/mobile (habits.tsx, habitColors.ts) so both read the same board.

export type CheckStatus = 'DONE' | 'PARTIAL' | null;

export interface HabitRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  weeklyTarget: number;
  scheduleDays: number[]; // 0=Sun … 6=Sat
  note: string | null;
  week: { day: string; status: CheckStatus }[];
  weekPercent: number;
  weeklyDone: number;
  currentStreak: number;
  longestStreak: number;
  today: CheckStatus;
}

export interface Board {
  weekStart: string;
  days: string[];
  todayIso: string;
  habits: HabitRow[];
  dailyScore: number;
  dailyDone: number;
  dailyDue: number;
}

export const HABIT_COLORS: Record<string, { base: string; soft: string }> = {
  indigo: { base: '#6366f1', soft: 'rgba(99,102,241,0.18)' },
  green: { base: '#22c55e', soft: 'rgba(34,197,94,0.18)' },
  orange: { base: '#f97316', soft: 'rgba(249,115,22,0.18)' },
  teal: { base: '#14b8a6', soft: 'rgba(20,184,166,0.18)' },
  violet: { base: '#7c3aed', soft: 'rgba(124,58,237,0.18)' },
  danger: { base: '#ef4444', soft: 'rgba(239,68,68,0.18)' },
};

export function habitColor(key: string) {
  return HABIT_COLORS[key] ?? HABIT_COLORS.indigo;
}

// Local calendar day as YYYY-MM-DD (not UTC: late evening in IST would roll over).
export function localToday(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function isoAddDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Board cell tap cycle: empty → ✅ → 🟡 → empty.
export function nextStatus(cur: CheckStatus): CheckStatus {
  if (cur === null) return 'DONE';
  if (cur === 'DONE') return 'PARTIAL';
  return null;
}

// A habit put away with Archive (GET /habits/archived): hidden from the board,
// history kept.
export interface ArchivedHabit {
  id: string; name: string; icon: string; color: string;
  archivedAt: string; totalCheckins: number; longestStreak: number;
}

// Under ['habits'] so every invalidate of the board refreshes it too.
export function archivedKey(today: string) {
  return ['habits', 'archived', today] as const;
}

export function boardKey(today: string, anchor: string) {
  return ['habits', today, anchor] as const;
}
