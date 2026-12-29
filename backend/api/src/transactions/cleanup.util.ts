// Helpers for "Fix names & categories": spotting transaction names that are
// not a real name, and the key a remembered name is saved under.

// Labels the parsers fall back to when an SMS/statement carries no name. Many
// different payees share one of these, so a whole group must never be renamed
// together — each entry is fixed on its own.
const GENERIC_NAMES = new Set([
  'upi payment',
  'upi transfer',
  'bank transaction',
  'neft transfer',
  'rtgs transfer',
  'imps transfer',
  'emi auto-debit',
  'unknown',
  'transfer',
  'payment',
]);

export type NameKind =
  | 'ok'       // looks like a real name ("Swiggy", "Ravi Kumar")
  | 'raw-id'   // a UPI ID or long number ("q123456789@ybl") — one payee, fix as a group
  | 'generic'; // a shared fallback label ("UPI Payment", "Anna Nagar branch") — fix one by one

export function nameKind(merchant: string): NameKind {
  const m = merchant.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!m) return 'generic';
  if (GENERIC_NAMES.has(m) || /\bbranch$/.test(m)) return 'generic';
  if (/[@!]/.test(m) || /\d{6,}/.test(m.replace(/[\s-]/g, ''))) return 'raw-id';
  return 'ok';
}

// Remembered names live in PayeeName, keyed by the other side's UPI ID. For
// entries that come with a name but no UPI ID (IOB debits: "payee RAVI K"),
// the key is the parsed name instead, prefixed so it can't clash with a UPI ID.
export function nameMemoryKey(merchant: string): string {
  return 'name:' + merchant.trim().toLowerCase().replace(/\s+/g, ' ');
}
