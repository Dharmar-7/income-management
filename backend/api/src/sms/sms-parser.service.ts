import { Injectable } from '@nestjs/common';
import { TransactionType, ImportSource } from '@prisma/client';

export interface ParsedSmsTransaction {
  merchant: string;
  amount: number;
  type: TransactionType;
  date: Date;
  source: ImportSource;
  upiRef: string | null;
  balance: number | null;   // null for IOB/TMB that don't include it
  isAtm: boolean;
  bank: string | null;      // short bank name ("IOB", "TMB", …) when recognisable
  note: string | null;      // extra detail worth keeping: payer remark, UPI ID, branch code
  upiId: string | null;     // the other side's UPI ID (lowercase) — key for remembered names
  rawSms: string;
}

export interface RawSms {
  body: string;
  date: number;   // epoch ms from Android
  address: string; // sender ID e.g. "VM-IOBCHN-S"
}

// ─── Filters ───────────────────────────────────────────────────────────────
// Bank alerts come from alphanumeric DLT headers ("VM-IOBCHN-S"); a phone
// number sender is a person, never a bank alert.
const PHONE_SENDER_RE = /^\+?\d[\d\s-]{5,}$/;
// TRAI DLT headers end in -P for promotional traffic (offers, ads).
const PROMO_HEADER_RE = /-P$/i;

// Messages that mention money but are not a completed transaction: OTPs,
// offers, loan pitches, payment requests, reminders for future debits.
// (Not links/"click"/"limit": real alerts often end with "Not you? click …" or
// "Avl credit limit Rs …".)
const NOT_A_TRANSACTION_RE = new RegExp([
  '\\botp\\b', 'one[\\s-]?time[\\s-]?password', 'verification code',
  'pre-?approved', '\\boffers?\\b', 'apply now', '\\beligible',
  'congratulations', '\\bwon\\b', '\\bwin\\b',
  'loan (?:of|up ?to|amount)', 'get up ?to',
  'will be (?:debited|credited|deducted)', 'to be (?:debited|credited)', 'due (?:on|date|by)', 'is due', 'amount due',
  'has requested', 'collect request', 'requested money', 'payment request',
  'reward points?', 'statement (?:is|has been) (?:generated|sent)',
  'failed', 'declined', 'unsuccessful',
].join('|'), 'i');

// Every real alert names the account/card/rail it touched.
const ACCOUNT_MARKER_RE = /a\/c|\bacc(?:oun)?t\b|\bacct\b|\bcard\b|x{2,}\d{2,}|\*{2,}\d{2,}|\bupi\b|\bvpa\b|\bneft\b|\bimps\b|\brtgs\b|\batm\b/i;

// Direction cues. Whichever appears FIRST in the message wins — e.g.
// "Rs.500 debited from A/c … and credited to x@ybl" is a debit for this user.
const DEBIT_CUE_RE = /\b(?:debited|debit of|spent|withdrawn|withdrawal|paid|sent|purchase|deducted|dr)\b/i;
const CREDIT_CUE_RE = /\b(?:credited|credit of|received|deposited|cr)\b/i;
const REFUND_CUE_RE = /refund|reversed|reversal|\btdr\b|cashback/i;

// The handle after a UPI ID's "@" ("ybl", "okaxis"). Handles have no dots, so
// a sentence's full stop isn't swallowed ("to zomato@icici.") and an email
// ("care@iob.in") isn't mistaken for a UPI ID.
const VPA_HANDLE = String.raw`([\w\-]+)(?![\w\-]|\.(?:com|in|co|org|net|gov|bank)\b)`;

const AMOUNT_RE =/(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)/gi;
// An amount right after one of these is a balance/limit, not the transaction.
const BALANCE_PREFIX_RE = /(?:bal(?:ance)?|limit)\s*(?:is|:|-)?\s*(?:Rs\.?|INR|₹)?\s*$/i;

// Sender-header fragments and full names → the short name users give their
// Bank in the app. Sender headers look like "VM-IOBCHN-S" / "JD-TMBANK".
const BANKS: { name: string; header: RegExp; body: RegExp }[] = [
  { name: 'IOB',      header: /IOB/i,              body: /indian overseas/i },
  { name: 'TMB',      header: /TMB/i,              body: /tamilnad mercantile/i },
  { name: 'SBI',      header: /SBI/i,              body: /state bank of india/i },
  { name: 'HDFC',     header: /HDFC/i,             body: /hdfc bank/i },
  { name: 'ICICI',    header: /ICICI/i,            body: /icici bank/i },
  { name: 'Axis',     header: /AXIS/i,             body: /axis bank/i },
  { name: 'Kotak',    header: /KOTAK/i,            body: /kotak/i },
  { name: 'Canara',   header: /CANBNK|CANARA/i,    body: /canara bank/i },
  { name: 'Indian Bank', header: /INDBNK|INDIANB/i, body: /\bindian bank\b/i },
  { name: 'KVB',      header: /KVB/i,              body: /karur vysya/i },
  { name: 'City Union', header: /CUB/i,            body: /city union/i },
];

@Injectable()
export class SmsParserService {

  parse(messages: RawSms[]): ParsedSmsTransaction[] {
    const results: ParsedSmsTransaction[] = [];

    for (const sms of messages) {
      const parsed = this.parseSingle(sms);
      if (parsed) results.push(parsed);
    }

    return results;
  }

  private parseSingle(sms: RawSms): ParsedSmsTransaction | null {
    const body = sms.body ?? '';
    const lower = body.toLowerCase();
    const address = (sms.address ?? '').trim();

    if (PHONE_SENDER_RE.test(address) || PROMO_HEADER_RE.test(address)) return null;
    if (NOT_A_TRANSACTION_RE.test(body)) return null;

    const isRefund = REFUND_CUE_RE.test(lower);
    const type = this.extractType(body, isRefund);
    if (!type) return null;                       // no debit/credit/refund verb
    if (!ACCOUNT_MARKER_RE.test(body)) return null;

    const amount = this.extractAmount(body);
    if (!amount || amount <= 0) return null;

    const date = new Date(sms.date);
    const upiRef = this.extractUpiRef(body);
    const balance = this.extractBalance(body);
    const isAtm = this.detectAtm(lower);
    const { merchant, note, upiId = null } = this.extractMerchant(body, lower, isAtm, upiRef, type);

    return {
      merchant,
      note,
      upiId,
      amount,
      type,
      date,
      source: ImportSource.SMS,
      upiRef,
      balance,
      isAtm,
      bank: this.detectBank(address, body),
      rawSms: body,
    };
  }

  // ─── Field extractors ──────────────────────────────────────────

  private extractType(body: string, isRefund: boolean): TransactionType | null {
    if (isRefund) return TransactionType.REFUND;
    const d = body.search(DEBIT_CUE_RE);
    const c = body.search(CREDIT_CUE_RE);
    if (d === -1 && c === -1) return null;
    if (c === -1) return TransactionType.DEBIT;
    if (d === -1) return TransactionType.CREDIT;
    return d < c ? TransactionType.DEBIT : TransactionType.CREDIT;
  }

  private extractAmount(body: string): number | null {
    // Patterns: "Rs.1,000.00", "Rs 1000", "INR 1,000", "₹1000". Take the first
    // amount that isn't a balance/limit ("Avl Bal: Rs.40,000").
    for (const m of body.matchAll(AMOUNT_RE)) {
      const before = body.slice(Math.max(0, (m.index ?? 0) - 20), m.index);
      if (BALANCE_PREFIX_RE.test(before)) continue;
      const value = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(value) && value > 0) return value;
    }
    return null;
  }

  private extractUpiRef(body: string): string | null {
    const patterns = [
      // "UPI Ref: 412345678012", "UPI Ref No: 412345678012", "UPI/412345678012"
      /(?:UPI\s*[Rr]ef(?:erence)?(?:\s*[Nn]o)?\.?:?\s*|UPI\/)(\d{10,})/,
      // "UPI/DR/412345678012/NAME", "UPI/CR/412345678012/…"
      /UPI\/(?:DR|CR|P2A|P2M)\/(\d{10,})/i,
      // "Ref No 412345678012", "RRN 412345678012", "UTR: SBIN1234567890"
      /(?:\bRef(?:erence)?\s*(?:No|Number)?|\bRRN|\bUTR)\.?\s*:?\s*([A-Z0-9]{10,})/i,
    ];
    for (const re of patterns) {
      const match = body.match(re);
      if (match) return match[1];
    }
    return null;
  }

  private extractBalance(body: string): number | null {
    // "Avl Bal: Rs.40,000", "Available Balance: Rs 40000", "Bal:40000"
    const match = body.match(
      /(?:Avl\.?\s*Bal(?:ance)?|Available\s*Bal(?:ance)?|Bal)\s*:?\s*(?:Rs\.?|INR|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i
    );
    if (!match) return null;

    // IOB sometimes returns "NA" — ignore
    if (match[1].toLowerCase() === 'na') return null;

    const value = parseFloat(match[1].replace(/,/g, ''));
    return isNaN(value) ? null : value;
  }

  private detectAtm(lower: string): boolean {
    return (
      lower.includes('atm') ||
      lower.includes('cash withdrawal') ||
      lower.includes('cash withd') ||
      lower.includes('atm withdrawal')
    );
  }

  private detectBank(address: string, body: string): string | null {
    // Strip the DLT prefix/suffix ("VM-IOBCHN-S" → "IOBCHN") before matching.
    const header = address.replace(/^[A-Z]{2}-/i, '').replace(/-[A-Z]$/i, '');
    for (const b of BANKS) {
      if (b.header.test(header) || b.body.test(body)) return b.name;
    }
    return null;
  }

  // Who the money went to / came from. Bank SMS formats differ a lot, so the
  // most specific patterns go first; a person's NAME beats a UPI ID whenever
  // the SMS carries one. Real samples (Nov–Dec 2026) are in the spec.
  private extractMerchant(
    body: string,
    lower: string,
    isAtm: boolean,
    upiRef: string | null,
    type: TransactionType,
  ): { merchant: string; note: string | null; upiId?: string | null } {
    if (isAtm) return { merchant: 'ATM Withdrawal', note: null };

    // Take the remark's line, then drop IOB's "-IOB." sign-off. (Two steps on
    // purpose: one regex with several adjacent \s* backtracks catastrophically
    // on a long run of spaces.)
    const remarkLine = body.match(/Payer\s+Remark\s*[-:]([^\n]*)/i)?.[1] ?? '';
    const remark = remarkLine.trim().replace(/(?:-\s*)?(?:IOB)?\.?$/i, '').trim() || null;

    // IOB UPI debit: "debited for payee MURUGAN S for Rs. 5.00"
    const payee = body.match(/\bpayee\s+([A-Za-z][A-Za-z0-9 .&'-]*?)\s+(?:for|on)\b/i);
    if (payee) return { merchant: titleCase(payee[1]), note: remark };

    // IOB UPI credit: "from RAMESH K-ramesh@okaxis(UPI Ref no …)" — IOB writes
    // the UPI ID with "!" for "@" ("bhimcashback!hdfcbank").
    const named = body.match(new RegExp(`\\bfrom\\s+([A-Za-z][A-Za-z0-9 .&']*?)\\s*-\\s*([\\w.\\-]+)[!@]${VPA_HANDLE}`, 'i'));
    if (named) {
      const vpa = `${named[2]}@${named[3]}`.toLowerCase();
      if (/cashback/i.test(named[2]) || /cashback/i.test(remark ?? '')) {
        return { merchant: /bhim/i.test(body) ? 'BHIM Cashback' : 'UPI Cashback', note: vpa, upiId: vpa };
      }
      return { merchant: titleCase(named[1]), note: [vpa, remark].filter(Boolean).join(' · '), upiId: vpa };
    }

    // A bare UPI ID: "to swiggy@icici", TMB's "A/c linked to q123456789@ybl"
    // (TMB never includes the person's name, only their UPI ID).
    const vpaMatch = body.match(new RegExp(`(?:to|at|from|by)\\s+(?:VPA\\s+)?([\\w.\\-]+)[@!]${VPA_HANDLE}`, 'i'));
    if (vpaMatch) {
      const vpa = `${vpaMatch[1]}@${vpaMatch[2]}`.toLowerCase();
      return { merchant: vpaLabel(vpaMatch[1], vpa), note: vpa, upiId: vpa };
    }

    // ICICI format: "amount UPI ref 123 - MERCHANT NAME"
    const dashMerchant = body.match(/UPI\s+ref\s+\d+\s+-\s+([^\n.]+)/i);
    if (dashMerchant) return { merchant: dashMerchant[1].trim(), note: remark };

    // Narration format: "UPI/DR/412345678012/MERCHANT NAME/…"
    const narration = body.match(/UPI\/(?:DR|CR|P2A|P2M)\/\d+\/([A-Za-z][A-Za-z .&]*[A-Za-z])/i);
    if (narration) return { merchant: narration[1].trim(), note: remark };

    // "transfer to NAME", "payment to NAME", "trf to NAME"; for credits "from NAME"
    const toMatch = body.match(/(?:transfer|payment|paid|trf|sent)\s+to\s+([A-Z][A-Za-z\s.&]+?)(?:\s+via|\s+on|\s+ref|\s+upi|\.|,|\n|$)/i);
    if (toMatch) return { merchant: toMatch[1].trim(), note: remark };
    if (type !== TransactionType.DEBIT) {
      const fromMatch = body.match(/\bfrom\s+([A-Z][A-Za-z\s.&]+?)(?:\s+via|\s+on|\s+ref|\s+upi|\.|,|\n|$)/i);
      if (fromMatch && !/^(?:your|a\/?c|account)\b/i.test(fromMatch[1])) return { merchant: fromMatch[1].trim(), note: remark };
    }

    // IOB branch / clearing entry: "Debited from SB-xxx1234 … [BDECS-T049 ]
    // ANNA NAGAR BRA on …" — the branch that posted it.
    const branch = body.match(/\[\s*([A-Z0-9-]+)\s*\]\s*([A-Za-z][A-Za-z0-9 .&'-]*?)\s+BR(?:A|ANCH)?\b/i);
    if (branch) {
      // An ECS code ("BDECS-…") is a loan EMI auto-debit (confirmed on real
      // IOB SMS, Dec 2026); otherwise name the branch that posted it.
      const where = `${titleCase(branch[2])} branch`;
      if (/ECS/i.test(branch[1])) return { merchant: 'EMI auto-debit', note: `ECS · ${where} · ${branch[1]}` };
      return { merchant: where, note: `Branch entry ${branch[1]}` };
    }

    // Card spend: "spent … at MERCHANT on"
    const atMatch = body.match(/\bat\s+([A-Z][A-Za-z0-9\s.&*'-]+?)(?:\s+on|\s+via|\.|,|\n|$)/i);
    if (atMatch && !/^atm\b/i.test(atMatch[1])) return { merchant: atMatch[1].trim(), note: remark };

    // Fallback labels based on type
    if (lower.includes('neft')) return { merchant: 'NEFT Transfer', note: remark };
    if (lower.includes('rtgs')) return { merchant: 'RTGS Transfer', note: remark };
    if (lower.includes('imps')) return { merchant: 'IMPS Transfer', note: remark };
    if (upiRef && /upi/i.test(body)) return { merchant: 'UPI Payment', note: remark };
    return { merchant: 'Bank Transaction', note: remark };
  }
}

// "MURUGAN S" → "Murugan S", "ANNA NAGAR" → "Anna Nagar". Names
// already in mixed case are left alone.
export function titleCase(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (_, sep: string, c: string) => sep + c.toUpperCase());
}

// A readable label for a UPI ID when that's all the SMS gives. Word-like IDs
// read as names ("swiggy@icici" → "Swiggy"); number-like ones (a phone
// number, or a PhonePe QR such as "q123456789@ybl") are kept whole so you can
// still tell them apart.
export function vpaLabel(local: string, vpa: string): string {
  const digits = (local.match(/\d/g) ?? []).length;
  if (digits >= 6) return vpa.toLowerCase();
  return local.charAt(0).toUpperCase() + local.slice(1);
}
