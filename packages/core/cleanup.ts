// "Fix names & categories" — shapes of GET /transactions/cleanup and the pure
// helpers behind the cleanup screen, shared by the phone app and the website.
// No React, no storage: each app keeps its own "looks fine" store and passes
// the map in.

export type CleanupIssue = 'raw-name' | 'no-category' | 'mixed-category';

export interface CleanupRow {
  id: string;
  amount: number;
  date: string;
  type: string;
  description: string | null;
  upiId: string | null;
  categoryId: string | null;
  bank: { name: string; color: string } | null;
}

export interface CleanupGroup {
  merchant: string;
  count: number;
  total: number;
  lastDate: string | null;
  kind: 'ok' | 'raw-id' | 'generic';
  issues: CleanupIssue[];
  categories: { id: string | null; name: string | null; icon: string | null; count: number }[];
  suggestedCategoryId: string | null;
  upiIds: string[];
  rows?: CleanupRow[];
}

export interface CleanupResponse {
  groups: CleanupGroup[];
  needsAttention: number;
  entries: number;
}

export interface CleanupUndo {
  rows: { id: string; merchant: string; categoryId: string | null; newMerchant: string; newCategoryId: string | null }[];
  payees: { key: string; name: string | null; categoryId: string | null; newName: string; newCategoryId: string | null }[];
}

export interface FixResult {
  updated: number;
  skipped: number;
  remembered: number;
  rememberFailed?: boolean;
  undo: CleanupUndo;
}

export interface FixBody {
  merchant: string;
  newName?: string;
  categoryId?: string;
  remember?: boolean;
  ids?: string[];
}

export const CLEANUP_KEY = ['tx-cleanup'] as const;

export const ISSUE_LABEL: Record<CleanupIssue, string> = {
  'raw-name': '🆔 Not a real name',
  'no-category': '❓ No category',
  'mixed-category': '🔀 Different categories',
};

// ─── "Looks fine" — names the user is happy with as they are ───────────────
// Some names really are filed under different categories (Amazon: shopping
// and groceries). Marking one "looks fine" hides it from Needs attention on
// this device. Saved with the problems it had then, so if it later gets a
// different problem it shows up again. On-device only (zero database cost).

export const FINE_STORAGE = 'velora-cleanup-ok';
export type FineMap = Record<string, string>; // name → problems when marked

export const issueSig = (g: Pick<CleanupGroup, 'issues'>) => g.issues.join(',');
export const isFine = (fine: FineMap, g: CleanupGroup) => g.issues.length > 0 && fine[g.merchant] === issueSig(g);
export const needsLook = (fine: FineMap, g: CleanupGroup) => g.issues.length > 0 && !isFine(fine, g);
export const attentionCount = (groups: CleanupGroup[], fine: FineMap) => groups.filter(g => needsLook(fine, g)).length;

// Read a stored "looks fine" map; anything malformed counts as empty.
export function parseFineMap(raw: string | null | undefined): FineMap {
  try {
    const v = JSON.parse(raw ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as FineMap) : {};
  } catch {
    return {};
  }
}

// Filter the list for the chosen tab and search text.
export function visibleGroups(groups: CleanupGroup[], tab: 'attention' | 'all', query: string, fine: FineMap = {}): CleanupGroup[] {
  const q = query.trim().toLowerCase();
  return groups.filter(g =>
    (tab === 'all' || needsLook(fine, g)) &&
    (!q || g.merchant.toLowerCase().includes(q) || g.upiIds.some(u => u.includes(q))));
}

// Existing names that match what's being typed — picking one merges the
// groups ("SWIGGY" → "Swiggy").
export function matchingNames(groups: CleanupGroup[], typed: string, self: string, max = 4): CleanupGroup[] {
  const q = typed.trim().toLowerCase();
  if (q.length < 2) return [];
  return groups
    .filter(g => g.kind === 'ok' && g.merchant !== self && g.merchant.toLowerCase() !== q && g.merchant.toLowerCase().includes(q))
    .sort((a, b) => b.count - a.count)
    .slice(0, max);
}

export function fixedMessage(r: Pick<FixResult, 'updated' | 'skipped' | 'rememberFailed'>): string {
  let msg = `Fixed ${r.updated} entr${r.updated === 1 ? 'y' : 'ies'}`;
  if (r.skipped) msg += ` · ${r.skipped} left (would duplicate another entry)`;
  if (r.rememberFailed) msg += ' · couldn’t save it for future SMS, try again';
  return msg;
}

export function undoneMessage(r: { restored: number; skipped: number }): string {
  if (!r.skipped) return 'Undone — back as it was';
  return `Undone ${r.restored} · ${r.skipped} kept (changed since, or would duplicate another entry)`;
}
