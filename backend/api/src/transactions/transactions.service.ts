import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionType, ImportSource } from '@prisma/client';
import { CreateTransactionDto } from './dto/create-transaction.dto';

export interface TransactionFilters {
  page: number;
  limit: number;
  search?: string;
  categoryId?: string;
  type?: TransactionType;
  source?: ImportSource;   // where it came from: SMS, MANUAL, STATEMENT, …
  dateFrom?: Date;
  dateTo?: Date;
  bankId?: string;         // a bank's id, or 'none' for transactions with no bank
  sortBy: 'date' | 'amount';
  sortOrder: 'asc' | 'desc';
  withTotals?: boolean;    // also return per-type sums for the whole filtered set
}

export interface TypeTotal { amount: number; count: number }

@Injectable()
export class TransactionsService {
  constructor(private prisma: PrismaService) {}

  // Resolve internal DB userId from Clerk ID (cached in PrismaService)
  private resolveUserId(clerkId: string): Promise<string> {
    return this.prisma.resolveUserId(clerkId);
  }

  // Paginated + filtered transaction list
  async findAll(clerkId: string, filters: TransactionFilters) {
    const userId = await this.resolveUserId(clerkId);
    const {
      page, limit, search, categoryId,
      type, source, dateFrom, dateTo, bankId, sortBy, sortOrder, withTotals,
    } = filters;

    const where = {
      userId,
      ...(search && {
        merchant: { contains: search, mode: 'insensitive' as const },
      }),
      ...(categoryId && { categoryId }),
      ...(type && { type }),
      ...(source && { source }),
      ...(bankId && { bankId: bankId === 'none' ? null : bankId }),
      ...((dateFrom || dateTo) && {
        date: {
          ...(dateFrom && { gte: dateFrom }),
          ...(dateTo && { lte: dateTo }),
        },
      }),
    };

    // Per-type sums over the WHOLE filtered set (not just this page) for the
    // "Spent ₹X · Received ₹Y" line. Opt-in, so only the first page pays for it,
    // and run alongside the page query — each Neon round-trip is slow.
    const [transactions, total, typeRows] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        include: { category: true, bank: { select: { id: true, name: true, color: true } } },
        // id as a tie-breaker keeps paging stable when many rows share a date/amount
        // (otherwise endless scroll can repeat or skip rows between pages).
        orderBy: [{ [sortBy]: sortOrder }, { id: sortOrder }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.transaction.count({ where }),
      withTotals
        ? this.prisma.transaction.groupBy({ by: ['type'], where, _sum: { amount: true }, _count: { _all: true } })
        : Promise.resolve(null),
    ]);

    let totals: Record<string, TypeTotal> | undefined;
    if (withTotals) {
      totals = {};
      for (const r of (typeRows ?? []) as { type: string; _sum: { amount: number | null }; _count: { _all: number } }[]) {
        totals[r.type] = { amount: Math.round((r._sum.amount ?? 0) * 100) / 100, count: r._count._all };
      }
    }

    return {
      data: transactions,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        ...(totals && { totals }),
      },
    };
  }

  // Compact transaction history for on-device analysis (Velora Brain insights,
  // planners and the ask box). ONE query on the (userId, date) index with only
  // the fields the analysis needs — instead of the device paging /transactions
  // 100 rows at a time, which costs a slow cross-region round-trip per page.
  // Window is clamped to 1–24 months and rows are capped to bound the payload.
  async getHistory(clerkId: string, months: number) {
    const userId = await this.resolveUserId(clerkId);
    const m = Math.min(Math.max(Math.floor(months) || 12, 1), 24);
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth() - m, 1); // start of the month, m months back

    const transactions = await this.prisma.transaction.findMany({
      where: { userId, date: { gte: from } },
      select: { id: true, amount: true, merchant: true, date: true, type: true, categoryId: true },
      orderBy: { date: 'desc' },
      take: TransactionsService.HISTORY_CAP,
    });

    return {
      from,
      months: m,
      truncated: transactions.length === TransactionsService.HISTORY_CAP,
      transactions,
    };
  }

  static readonly HISTORY_CAP = 5000;

  // Summary — total income, expenses, net savings for the current month (or all time)
  async getSummary(clerkId: string, month?: number, year?: number) {
    const userId = await this.resolveUserId(clerkId);
    const now = new Date();
    const m = month ?? now.getMonth() + 1;
    const y = year ?? now.getFullYear();

    const startOfMonth = new Date(y, m - 1, 1);
    const endOfMonth = new Date(y, m, 0, 23, 59, 59);

    // One grouped query instead of four separate aggregates — Postgres sums
    // every type in a single round-trip.
    const grouped = await this.prisma.transaction.groupBy({
      by: ['type'],
      where: { userId, date: { gte: startOfMonth, lte: endOfMonth } },
      _sum: { amount: true },
    });
    const sumByType = (t: TransactionType) =>
      grouped.find(g => g.type === t)?._sum.amount ?? 0;

    const totalIncome = sumByType(TransactionType.CREDIT);
    const totalExpenses = sumByType(TransactionType.DEBIT);
    const totalRefunds = sumByType(TransactionType.REFUND);
    const totalInvestments = sumByType(TransactionType.INVESTMENT);
    // Refunds reduce expenses; INVESTMENT transfers are excluded entirely
    const netExpenses = totalExpenses - totalRefunds;

    return {
      month: m,
      year: y,
      totalIncome,
      totalExpenses: netExpenses,
      totalRefunds,
      totalInvestments,
      netSavings: totalIncome - netExpenses,
    };
  }

  // Spending breakdown by category
  async getByCategory(clerkId: string, month?: number, year?: number) {
    const userId = await this.resolveUserId(clerkId);
    const now = new Date();
    const m = month ?? now.getMonth() + 1;
    const y = year ?? now.getFullYear();

    const startOfMonth = new Date(y, m - 1, 1);
    const endOfMonth = new Date(y, m, 0, 23, 59, 59);

    const results = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: {
        userId,
        type: TransactionType.DEBIT,   // INVESTMENT excluded — not a spending category
        date: { gte: startOfMonth, lte: endOfMonth },
        categoryId: { not: null },
      },
      _sum: { amount: true },
      orderBy: { _sum: { amount: 'desc' } },
    });

    // Enrich with category names
    const categories = await this.prisma.category.findMany({
      where: { id: { in: results.map(r => r.categoryId!).filter(Boolean) } },
    });
    const categoryMap = new Map(categories.map(c => [c.id, c]));

    return results.map(r => ({
      category: categoryMap.get(r.categoryId!) ?? { name: 'Other', icon: '📦' },
      total: r._sum.amount ?? 0,
    }));
  }

  // Monthly income vs expenses for the last 6 months.
  // Uses a single raw SQL query instead of 12 separate aggregate calls.
  async getByMonth(clerkId: string) {
    const userId = await this.resolveUserId(clerkId);
    const now = new Date();
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    // One query, grouped by year+month — Postgres does all the work
    const rows = await this.prisma.$queryRaw<
      { yr: number; mo: number; type: string; total: number }[]
    >`
      SELECT
        EXTRACT(YEAR FROM date)::int  AS yr,
        EXTRACT(MONTH FROM date)::int AS mo,
        type,
        COALESCE(SUM(amount), 0)      AS total
      FROM "Transaction"
      WHERE "userId" = ${userId}
        AND date >= ${sixMonthsAgo}
        AND type != 'INVESTMENT'
      GROUP BY yr, mo, type
      ORDER BY yr, mo
    `;

    // Build the output array — one entry per month
    const monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const result: { month: string; year: number; income: number; expenses: number }[] = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yr = d.getFullYear();
      const mo = d.getMonth() + 1;

      const income = rows.find(r => r.yr === yr && r.mo === mo && r.type === 'CREDIT');
      const expenses = rows.find(r => r.yr === yr && r.mo === mo && r.type === 'DEBIT');

      result.push({
        month: monthNames[mo],
        year: yr,
        income: Number(income?.total ?? 0),
        expenses: Number(expenses?.total ?? 0),
      });
    }

    return result;
  }

  // Get a single transaction by ID
  async findOne(clerkId: string, transactionId: string) {
    const userId = await this.resolveUserId(clerkId);
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId, userId },
      include: { category: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found.');
    return tx;
  }

  // List all categories for the picker. "Transport"/"Travel" were retired in favour of
  // explicit travel modes (Cab & Auto / Bus / Train / Flight); their rows are kept so old
  // transactions keep their label, but they're hidden here so they're no longer selectable.
  getCategories() {
    return this.prisma.category.findMany({
      where: { name: { notIn: ['Transport', 'Travel'] } },
      orderBy: { name: 'asc' },
    });
  }

  // Update a transaction. Any subset of fields may be supplied — only what the
  // client sends is changed. This lets users fix an imported transaction whose
  // merchant/amount/date the parser got wrong, re-categorise it, change its type,
  // or add a note.
  async update(
    clerkId: string,
    transactionId: string,
    data: {
      amount?: number;
      merchant?: string;
      type?: TransactionType;
      date?: string;
      categoryId?: string;
      bankId?: string;
      description?: string;
      rememberName?: boolean;
    },
  ) {
    const userId = await this.resolveUserId(clerkId);

    // Build the Prisma update payload from only the fields that were provided.
    // Empty strings for category/bank/note mean "clear it" (→ null).
    const update: {
      amount?: number;
      merchant?: string;
      type?: TransactionType;
      date?: Date;
      categoryId?: string | null;
      bankId?: string | null;
      description?: string | null;
    } = {};
    if (data.amount !== undefined) update.amount = data.amount;
    if (data.merchant !== undefined) update.merchant = data.merchant.trim();
    if (data.type !== undefined) update.type = data.type;
    if (data.date !== undefined) update.date = new Date(data.date);
    if (data.categoryId !== undefined) update.categoryId = data.categoryId || null;
    if (data.bankId !== undefined) update.bankId = data.bankId || null;
    if (data.description !== undefined) update.description = data.description.trim() || null;

    try {
      const updated = await this.prisma.transaction.update({
        where: { id: transactionId, userId },
        data: update,
        include: { category: true, bank: { select: { id: true, name: true, color: true } } },
      });
      if (data.rememberName && updated.upiId && data.merchant !== undefined && updated.merchant) {
        const renamedOthers = await this.rememberName(userId, updated);
        return { ...updated, renamedOthers };
      }
      return updated;
    } catch (e: any) {
      // Editing merchant/amount/date can collide with the @@unique([userId, merchant, amount, date])
      if (e?.code === 'P2002') {
        throw new ConflictException(
          'Another transaction with the same merchant, amount, and date already exists.',
        );
      }
      // update() throws P2025 when no row matches the id+userId (wrong owner / deleted)
      if (e?.code === 'P2025') {
        throw new NotFoundException('Transaction not found.');
      }
      throw e;
    }
  }

  // "Remember this name": the user renamed a transaction that came with only a
  // UPI ID (TMB SMS carry no names). Save UPI ID → name (and category) so later
  // SMS from that UPI ID use it, and rename their earlier transactions from it.
  // Returns how many earlier transactions were renamed.
  private async rememberName(
    userId: string,
    tx: { id: string; upiId: string | null; merchant: string; categoryId: string | null },
  ): Promise<number> {
    const upiId = tx.upiId!.toLowerCase();
    await this.prisma.payeeName.upsert({
      where: { userId_upiId: { userId, upiId } },
      update: { name: tx.merchant, categoryId: tx.categoryId },
      create: { userId, upiId, name: tx.merchant, categoryId: tx.categoryId },
    });

    const data = { merchant: tx.merchant, ...(tx.categoryId ? { categoryId: tx.categoryId } : {}) };
    const where = { userId, upiId, id: { not: tx.id }, NOT: { merchant: tx.merchant } };
    try {
      return (await this.prisma.transaction.updateMany({ where, data })).count;
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e;
      // One of them would clash with an existing entry (same name, amount and
      // time) — rename the rest one by one and leave that one as it is.
      const rows = await this.prisma.transaction.findMany({ where, select: { id: true } });
      let count = 0;
      for (const r of rows) {
        try {
          await this.prisma.transaction.update({ where: { id: r.id }, data });
          count++;
        } catch (err: any) {
          if (err?.code !== 'P2002') throw err;
        }
      }
      return count;
    }
  }

  // Create a manual transaction
  async create(clerkId: string, dto: CreateTransactionDto) {
    const userId = await this.resolveUserId(clerkId);
    try {
      return await this.prisma.transaction.create({
        data: {
          userId,
          amount: dto.amount,
          merchant: dto.merchant.trim(),
          description: dto.description?.trim() || null,
          date: new Date(dto.date),
          type: dto.type,
          source: ImportSource.MANUAL,
          categoryId: dto.categoryId || null,
          bankId: dto.bankId || null,
        },
        include: { category: true, bank: { select: { id: true, name: true, color: true } } },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        throw new ConflictException(
          'A transaction with the same merchant, amount, and date already exists.',
        );
      }
      throw e;
    }
  }

  // Delete any of the user's transactions — manual or imported (SMS/statement),
  // e.g. a mis-parsed SMS. Loan payments, saving contributions and settlements
  // hold a bare transactionId (no FK), so unlink those in the same DB transaction
  // rather than leave them pointing at a row that no longer exists.
  async remove(clerkId: string, transactionId: string) {
    const userId = await this.resolveUserId(clerkId);
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId, userId },
      select: { id: true },
    });
    if (!tx) throw new NotFoundException('Transaction not found.');
    const id = tx.id;
    await this.prisma.$transaction([
      this.prisma.loanPayment.updateMany({ where: { transactionId: id }, data: { transactionId: null } }),
      this.prisma.savingContribution.updateMany({ where: { transactionId: id }, data: { transactionId: null } }),
      this.prisma.settlementEntry.updateMany({ where: { transactionId: id }, data: { transactionId: null } }),
      this.prisma.settlement.updateMany({ where: { originalTxId: id }, data: { originalTxId: null } }),
      this.prisma.settlement.updateMany({ where: { repaymentTxId: id }, data: { repaymentTxId: null } }),
      this.prisma.transaction.delete({ where: { id } }),
    ]);
    return { message: 'Transaction deleted.' };
  }

  // Delete many at once (multi-select). Only ids that belong to this user are
  // touched; anything else (already gone, someone else's) is silently skipped
  // and reflected in the returned count. Same unlinking as remove(), all in one
  // DB transaction so it's all-or-nothing — and one round-trip set, not N.
  async removeMany(clerkId: string, ids: string[]) {
    const userId = await this.resolveUserId(clerkId);
    const unique = [...new Set(ids)];
    const owned = await this.prisma.transaction.findMany({
      where: { id: { in: unique }, userId },
      select: { id: true },
    });
    const found = owned.map(t => t.id);
    if (!found.length) return { deleted: 0 };
    const inIds = { in: found };
    await this.prisma.$transaction([
      this.prisma.loanPayment.updateMany({ where: { transactionId: inIds }, data: { transactionId: null } }),
      this.prisma.savingContribution.updateMany({ where: { transactionId: inIds }, data: { transactionId: null } }),
      this.prisma.settlementEntry.updateMany({ where: { transactionId: inIds }, data: { transactionId: null } }),
      this.prisma.settlement.updateMany({ where: { originalTxId: inIds }, data: { originalTxId: null } }),
      this.prisma.settlement.updateMany({ where: { repaymentTxId: inIds }, data: { repaymentTxId: null } }),
      this.prisma.transaction.deleteMany({ where: { id: inIds, userId } }),
    ]);
    return { deleted: found.length };
  }

  // Set (or clear, with null) the bank on many of the user's transactions at
  // once (multi-select → Set bank). The bank must be the user's own; ids that
  // aren't the user's are skipped by the userId filter.
  async setBankMany(clerkId: string, ids: string[], bankId: string | null) {
    const userId = await this.resolveUserId(clerkId);
    if (bankId) {
      const bank = await this.prisma.bank.findFirst({ where: { id: bankId, userId }, select: { id: true } });
      if (!bank) throw new NotFoundException('Bank not found.');
    }
    const { count } = await this.prisma.transaction.updateMany({
      where: { id: { in: [...new Set(ids)] }, userId },
      data: { bankId },
    });
    return { updated: count };
  }
}
