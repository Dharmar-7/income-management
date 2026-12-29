import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TransactionType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CategorizerService } from '../import/categorizer.service';
import { nameKind, nameMemoryKey, NameKind } from './cleanup.util';
import { CleanupFixDto, CleanupUndoDto } from './dto/cleanup.dto';

// "Fix names & categories": groups the user's transactions by name, flags the
// groups that look wrong (a UPI ID or fallback label as the name, no real
// category, or the same name filed under different categories), and fixes a
// whole group in one go — with an undo, and optionally remembered for future SMS.

export type CleanupIssue = 'raw-name' | 'no-category' | 'mixed-category';

export interface CleanupRow {
  id: string;
  amount: number;
  date: Date;
  type: TransactionType;
  description: string | null;
  upiId: string | null;
  categoryId: string | null;
  bank: { name: string; color: string } | null;
}

export interface CleanupGroup {
  merchant: string;
  count: number;
  total: number;
  lastDate: Date | null;
  kind: NameKind;
  issues: CleanupIssue[];
  // Categories this name is filed under, most used first (id null = none).
  categories: { id: string | null; name: string | null; icon: string | null; count: number }[];
  suggestedCategoryId: string | null;
  upiIds: string[];
  rows?: CleanupRow[]; // shared labels only: the entries, newest first
}

// What a fix changed: the old values to put back, and the new ones it set.
export interface CleanupUndo {
  rows: { id: string; merchant: string; categoryId: string | null; newMerchant: string; newCategoryId: string | null }[];
  payees: { key: string; name: string | null; categoryId: string | null; newName: string; newCategoryId: string | null }[];
}

const MAX_GROUPS = 1000;
const ROWS_PER_GENERIC = 50;
const UPI_IDS_SHOWN = 5;

@Injectable()
export class CleanupService {
  constructor(
    private prisma: PrismaService,
    private categorizer: CategorizerService,
  ) {}

  async groups(clerkId: string): Promise<{ groups: CleanupGroup[]; needsAttention: number; entries: number }> {
    const userId = await this.prisma.resolveUserId(clerkId);

    const [byCat, byUpi, cats] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['merchant', 'categoryId'],
        where: { userId },
        _count: { _all: true },
        _sum: { amount: true },
        _max: { date: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['merchant', 'upiId'],
        where: { userId, upiId: { not: null } },
      }),
      this.prisma.category.findMany({ select: { id: true, name: true, icon: true } }),
    ]);

    const catById = new Map(cats.map(c => [c.id, c]));
    const otherId = cats.find(c => c.name === 'Other')?.id ?? null;
    const isReal = (id: string | null) => !!id && id !== otherId && catById.has(id);

    const upiByName = new Map<string, string[]>();
    for (const r of byUpi) {
      if (!r.upiId) continue;
      const list = upiByName.get(r.merchant) ?? [];
      list.push(r.upiId);
      upiByName.set(r.merchant, list);
    }

    const map = new Map<string, CleanupGroup>();
    for (const r of byCat) {
      let g = map.get(r.merchant);
      if (!g) {
        g = {
          merchant: r.merchant, count: 0, total: 0, lastDate: null,
          kind: nameKind(r.merchant), issues: [], categories: [],
          suggestedCategoryId: null, upiIds: (upiByName.get(r.merchant) ?? []).slice(0, UPI_IDS_SHOWN),
        };
        map.set(r.merchant, g);
      }
      const n = r._count._all;
      g.count += n;
      g.total += r._sum.amount ?? 0;
      if (r._max.date && (!g.lastDate || r._max.date > g.lastDate)) g.lastDate = r._max.date;
      const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
      g.categories.push({ id: cat ? cat.id : null, name: cat?.name ?? null, icon: cat?.icon ?? null, count: n });
    }

    for (const g of map.values()) {
      g.categories.sort((a, b) => b.count - a.count);
      g.total = Math.round(g.total * 100) / 100;
      const real = g.categories.filter(c => isReal(c.id));
      if (g.kind !== 'ok') g.issues.push('raw-name');
      if (real.length < g.categories.length) g.issues.push('no-category');
      if (real.length > 1) g.issues.push('mixed-category');
      // A guess from the name, offered when it isn't already the main category.
      const guess = g.kind === 'ok' ? this.categorizer.getCategoryId(g.merchant) : '';
      if (isReal(guess) && guess !== g.categories[0]?.id) g.suggestedCategoryId = guess;
    }

    const groups = [...map.values()]
      .sort((a, b) => (b.issues.length ? 1 : 0) - (a.issues.length ? 1 : 0) || b.count - a.count || a.merchant.localeCompare(b.merchant))
      .slice(0, MAX_GROUPS);

    // Shared labels can't be renamed as a group, so send their entries along.
    const generic = groups.filter(g => g.kind === 'generic');
    await Promise.all(generic.map(async g => {
      g.rows = await this.prisma.transaction.findMany({
        where: { userId, merchant: g.merchant },
        orderBy: { date: 'desc' },
        take: ROWS_PER_GENERIC,
        select: {
          id: true, amount: true, date: true, type: true, description: true, upiId: true, categoryId: true,
          bank: { select: { name: true, color: true } },
        },
      });
    }));

    const flagged = groups.filter(g => g.issues.length);
    return { groups, needsAttention: flagged.length, entries: flagged.reduce((s, g) => s + g.count, 0) };
  }

  async fix(clerkId: string, dto: CleanupFixDto) {
    const userId = await this.prisma.resolveUserId(clerkId);
    const merchant = dto.merchant;
    const newName = dto.newName?.trim() || undefined;
    const renaming = newName !== undefined && newName !== merchant;
    if (!renaming && !dto.categoryId) throw new BadRequestException('Nothing to change: give a new name or a category.');

    if (dto.categoryId) {
      const cat = await this.prisma.category.findUnique({ where: { id: dto.categoryId }, select: { id: true } });
      if (!cat) throw new BadRequestException('That category no longer exists.');
    }

    const kind = nameKind(merchant);
    // A shared label ("UPI Payment") covers many payees: only chosen entries.
    if (kind === 'generic' && !dto.ids?.length) {
      throw new BadRequestException('Pick which entries to change — this name is shared by different payees.');
    }

    const select = { id: true, merchant: true, categoryId: true, upiId: true } as const;
    const group = await this.prisma.transaction.findMany({
      where: { userId, merchant, ...(dto.ids?.length ? { id: { in: dto.ids } } : {}) },
      select,
    });
    if (!group.length) throw new NotFoundException('No transactions with that name.');

    const finalName = newName ?? merchant;
    const data: { merchant?: string; categoryId?: string } = {
      ...(renaming ? { merchant: finalName } : {}),
      ...(dto.categoryId ? { categoryId: dto.categoryId } : {}),
    };

    // Remember for future SMS:
    //  • by each UPI ID in the group;
    //  • by the old name itself, when it's a real name and some entries have no
    //    UPI ID (IOB debits: "payee MURUGAN S") — never when all entries have
    //    UPI IDs, or "Ravi" from ravi@okaxis would also catch ravi@axl;
    //  • and any memory that currently gives this name ("name:murugan s" →
    //    "Murugan (milk)"), so a second fix of a renamed name still reaches the
    //    SMS that produce it.
    const upiIds = [...new Set(group.map(t => t.upiId?.toLowerCase()).filter((x): x is string => !!x))];
    const wholeGroup = !dto.ids?.length;
    let keys: string[] = [];
    if (dto.remember) {
      const nameKey = kind === 'ok' && wholeGroup && group.some(t => !t.upiId) ? [nameMemoryKey(merchant)] : [];
      const aliases = kind === 'ok' && wholeGroup
        ? (await this.prisma.payeeName.findMany({ where: { userId, name: merchant }, select: { upiId: true } })).map(p => p.upiId)
        : [];
      keys = [...new Set([...upiIds, ...nameKey, ...aliases])];
    }

    // Other entries from the same UPI IDs (under another name) get the same fix.
    const others = keys.length && upiIds.length
      ? await this.prisma.transaction.findMany({
          where: { userId, upiId: { in: upiIds }, id: { notIn: group.map(t => t.id) }, NOT: { merchant: finalName } },
          select,
        })
      : [];
    const targets = [...group, ...others];

    const before = keys.length
      ? await this.prisma.payeeName.findMany({ where: { userId, upiId: { in: keys } }, select: { upiId: true, name: true, categoryId: true } })
      : [];

    const { done, skipped } = await this.updateEach(userId, targets.map(t => t.id), data);
    const changed = new Set(done);
    const undo: CleanupUndo = {
      rows: targets.filter(t => changed.has(t.id)).map(t => ({
        id: t.id,
        merchant: t.merchant,
        categoryId: t.categoryId,
        // What the fix set — undo only puts back entries still like this.
        newMerchant: data.merchant ?? t.merchant,
        newCategoryId: data.categoryId ?? t.categoryId,
      })),
      payees: [],
    };

    // The entries are already changed, so a failed memory save must not lose
    // the undo: stop there and report it.
    let rememberFailed = false;
    for (const key of keys) {
      const prev = before.find(p => p.upiId === key);
      const categoryId = dto.categoryId ?? prev?.categoryId ?? null;
      // Only re-filing (no rename): keep a name the user gave this UPI ID before.
      const name = renaming ? finalName : (prev?.name ?? finalName);
      try {
        await this.prisma.payeeName.upsert({
          where: { userId_upiId: { userId, upiId: key } },
          update: { name, categoryId },
          create: { userId, upiId: key, name, categoryId },
        });
      } catch {
        rememberFailed = true;
        break;
      }
      undo.payees.push({ key, name: prev?.name ?? null, categoryId: prev?.categoryId ?? null, newName: name, newCategoryId: categoryId });
    }
    return { updated: done.length, skipped, remembered: undo.payees.length, rememberFailed, undo };
  }

  async undo(clerkId: string, dto: CleanupUndoDto) {
    const userId = await this.prisma.resolveUserId(clerkId);

    // Entries changed again since the fix (by hand, or by a later fix) are left
    // alone, so a late Undo never wipes newer work.
    const current = dto.rows.length
      ? await this.prisma.transaction.findMany({
          where: { userId, id: { in: dto.rows.map(r => r.id) } },
          select: { id: true, merchant: true, categoryId: true },
        })
      : [];
    const now = new Map(current.map(r => [r.id, r]));
    let skipped = 0;

    // Rows with the same old name + category go back together.
    const batches = new Map<string, { merchant: string; categoryId: string | null; ids: string[] }>();
    for (const r of dto.rows) {
      const cur = now.get(r.id);
      const untouched = !!cur
        && (r.newMerchant === undefined || cur.merchant === r.newMerchant)
        && (r.newCategoryId === undefined || cur.categoryId === (r.newCategoryId ?? null));
      if (!untouched) { skipped++; continue; }
      const categoryId = r.categoryId ?? null;
      const k = JSON.stringify([r.merchant, categoryId]);
      const b = batches.get(k) ?? { merchant: r.merchant, categoryId, ids: [] };
      b.ids.push(r.id);
      batches.set(k, b);
    }
    let restored = 0;
    for (const b of batches.values()) {
      const res = await this.updateEach(userId, b.ids, { merchant: b.merchant, categoryId: b.categoryId });
      restored += res.done.length;
      skipped += res.skipped;
    }

    const memory = dto.payees.length
      ? await this.prisma.payeeName.findMany({
          where: { userId, upiId: { in: dto.payees.map(p => p.key) } },
          select: { upiId: true, name: true, categoryId: true },
        })
      : [];
    for (const p of dto.payees) {
      const cur = memory.find(m => m.upiId === p.key);
      // Changed since the fix → leave the newer memory as it is.
      if (p.newName !== undefined && (!cur || cur.name !== p.newName || cur.categoryId !== (p.newCategoryId ?? null))) continue;
      if (p.name == null) {
        await this.prisma.payeeName.deleteMany({ where: { userId, upiId: p.key } });
      } else {
        await this.prisma.payeeName.upsert({
          where: { userId_upiId: { userId, upiId: p.key } },
          update: { name: p.name, categoryId: p.categoryId ?? null },
          create: { userId, upiId: p.key, name: p.name, categoryId: p.categoryId ?? null },
        });
      }
    }
    return { restored, skipped };
  }

  // Update the given entries (only the user's own). Renaming onto a name that
  // already has an entry with the same amount and time would break the
  // no-duplicates rule — those few are left as they are and counted as skipped.
  private async updateEach(
    userId: string,
    ids: string[],
    data: { merchant?: string; categoryId?: string | null },
  ): Promise<{ done: string[]; skipped: number }> {
    if (!ids.length) return { done: [], skipped: 0 };
    try {
      const owned = await this.prisma.transaction.findMany({ where: { userId, id: { in: ids } }, select: { id: true } });
      const ownedIds = owned.map(o => o.id);
      if (!ownedIds.length) return { done: [], skipped: ids.length };
      await this.prisma.transaction.updateMany({ where: { userId, id: { in: ownedIds } }, data });
      return { done: ownedIds, skipped: 0 };
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
    const done: string[] = [];
    let skipped = 0;
    for (const id of ids) {
      try {
        await this.prisma.transaction.update({ where: { id, userId }, data });
        done.push(id);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2002' || e.code === 'P2025')) skipped++;
        else throw e;
      }
    }
    return { done, skipped };
  }
}
