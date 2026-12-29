import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TransactionType, ImportSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CategorizerService } from '../import/categorizer.service';
import { SmsParserService, RawSms, ParsedSmsTransaction } from './sms-parser.service';
import { nameKind, nameMemoryKey } from '../transactions/cleanup.util';

export interface SmsSyncResult {
  imported: number;
  skipped: number;       // already existed (same SMS, same UPI ref, or a manual/statement entry)
  failed: number;
  importedIds: string[]; // the rows this sync created — lets the app offer "Undo"
  atmTransactions: AtmEntry[];  // returned so mobile can prompt user
}

// Bank SMS are Indian; "same day" must mean the IST calendar day, not the
// server's UTC day, or a 1 am payment is compared against yesterday's rows.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export function istDayBounds(d: Date): { start: Date; end: Date } {
  const startMs = Math.floor((d.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  return { start: new Date(startMs), end: new Date(startMs + DAY_MS - 1) };
}

export interface AtmEntry {
  amount: number;
  date: string;
  rawSms: string;
}

@Injectable()
export class SmsSyncService {
  constructor(
    private prisma: PrismaService,
    private parser: SmsParserService,
    private categorizer: CategorizerService,
  ) {}

  private async resolveUserId(clerkId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { clerkId },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found.');
    return user.id;
  }

  async sync(clerkId: string, messages: RawSms[]): Promise<SmsSyncResult> {
    const userId = await this.resolveUserId(clerkId);
    // Oldest first, so a same-day manual entry is matched by the earliest SMS.
    const parsed = this.parser.parse(messages).sort((a, b) => a.date.getTime() - b.date.getTime());

    let imported = 0;
    let skipped = 0;
    let failed = 0;
    const importedIds: string[] = [];
    const atmTransactions: AtmEntry[] = [];

    // Link each SMS to the user's Bank ("IOB", "TMB") so it gets that colour.
    const banks = parsed.length
      ? await this.prisma.bank.findMany({ where: { userId }, select: { id: true, name: true } })
      : [];
    // Manual/statement rows already matched to an SMS in this run — each can
    // absorb only one SMS, so two real ₹20 payments on one day both import.
    const claimed = new Set<string>();
    // Names the user gave to UPI IDs ("q123456789@ybl" → "Tea shop").
    const remembered = await this.rememberedNames(userId, parsed);

    for (const tx of parsed) {
      try {
        if (await this.isDuplicate(userId, tx, claimed)) {
          skipped++;
          continue;
        }

        const known = (tx.upiId ? remembered.get(tx.upiId) : undefined)
          ?? (!tx.upiId && nameKind(tx.merchant) === 'ok' ? remembered.get(nameMemoryKey(tx.merchant)) : undefined);
        const merchant = known?.name ?? tx.merchant;
        const categoryId = known?.categoryId || this.categorizer.getCategoryId(merchant) || undefined;

        const created = await this.prisma.transaction.create({
          select: { id: true },
          data: {
            userId,
            merchant,
            amount: tx.amount,
            date: tx.date,
            type: tx.type,
            source: tx.source,
            upiRef: tx.upiRef ?? undefined,
            upiId: tx.upiId ?? undefined,
            description: tx.note ?? null, // UPI ID / payer remark / branch code
            categoryId,
            bankId: this.matchBank(banks, tx.bank),
          },
        });

        imported++;
        if (created?.id) importedIds.push(created.id);

        // Track ATM transactions to prompt cash-in-hand on mobile
        if (tx.isAtm && tx.type === TransactionType.DEBIT) {
          atmTransactions.push({
            amount: tx.amount,
            date: tx.date.toISOString(),
            rawSms: tx.rawSms,
          });
        }
      } catch (e) {
        // A unique-constraint hit means this exact transaction already exists
        // (e.g. a race with a parallel sync) — that's a skip, not a failure.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') skipped++;
        else failed++;
      }
    }

    // Update last SMS sync timestamp
    await this.prisma.user.update({
      where: { clerkId },
      data: { smsSyncedAt: new Date() },
    });

    return { imported, skipped, failed, importedIds, atmTransactions };
  }

  // The user's remembered names for the UPI IDs in this batch — and for the
  // names themselves ("name:ravi k"), for SMS that carry a name but no UPI ID.
  // A remembered category is used only if it still exists.
  private async rememberedNames(
    userId: string,
    parsed: ParsedSmsTransaction[],
  ): Promise<Map<string, { name: string; categoryId: string | null }>> {
    const ids = [...new Set([
      ...parsed.map(t => t.upiId).filter((x): x is string => !!x),
      ...parsed.filter(t => !t.upiId && nameKind(t.merchant) === 'ok').map(t => nameMemoryKey(t.merchant)),
    ])];
    if (!ids.length) return new Map();
    const rows = await this.prisma.payeeName.findMany({
      where: { userId, upiId: { in: ids } },
      select: { upiId: true, name: true, categoryId: true },
    });
    const catIds = [...new Set(rows.map(r => r.categoryId).filter((x): x is string => !!x))];
    const live = catIds.length
      ? new Set((await this.prisma.category.findMany({ where: { id: { in: catIds } }, select: { id: true } })).map(c => c.id))
      : new Set<string>();
    return new Map(rows.map(r => [r.upiId, { name: r.name, categoryId: r.categoryId && live.has(r.categoryId) ? r.categoryId : null }]));
  }

  private matchBank(banks: { id: string; name: string }[], hint: string | null): string | undefined {
    if (!hint) return undefined;
    const h = hint.toLowerCase();
    const bank = banks.find(b => {
      const n = b.name.trim().toLowerCase();
      return n === h || n.includes(h) || h.includes(n);
    });
    return bank?.id;
  }

  // Three-tier deduplication
  private async isDuplicate(userId: string, tx: ParsedSmsTransaction, claimed: Set<string>): Promise<boolean> {
    // Tier 1: the very same SMS read again — same amount and the SMS's exact
    // timestamp (to the millisecond). Deliberately NOT matched on the name, so
    // a re-read after the name parser improves (or after you rename the entry)
    // still counts as already imported.
    const sameSms = await this.prisma.transaction.findFirst({
      where: { userId, amount: tx.amount, date: tx.date, source: ImportSource.SMS },
      select: { id: true },
    });
    if (sameSms) return true;

    // Tier 2: UPI / reference number match — most reliable across sources
    if (tx.upiRef) {
      const existing = await this.prisma.transaction.findUnique({
        where: { userId_upiRef: { userId, upiRef: tx.upiRef } },
        select: { id: true },
      });
      if (existing) return true;
    }

    // Tier 3: same amount + type on the same day, but only against entries
    // that did NOT come from SMS (typed in manually or from a statement). Two
    // SMS for the same amount on one day are two real payments, not duplicates.
    const { start, end } = istDayBounds(tx.date);

    const sameDay = await this.prisma.transaction.findMany({
      where: {
        userId,
        amount: tx.amount,
        type: tx.type,
        source: { not: ImportSource.SMS },
        date: { gte: start, lte: end },
      },
      select: { id: true },
    });
    const match = sameDay.find(r => !claimed.has(r.id));
    if (match) {
      claimed.add(match.id);
      return true;
    }
    return false;
  }

  // Return the last SMS sync date so mobile knows where to start reading from
  async getLastSyncDate(clerkId: string): Promise<Date | null> {
    const user = await this.prisma.user.findUnique({
      where: { clerkId },
      select: { smsSyncedAt: true },
    });
    return user?.smsSyncedAt ?? null;
  }
}
