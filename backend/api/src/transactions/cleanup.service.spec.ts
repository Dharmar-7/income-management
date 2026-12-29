import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CleanupService } from './cleanup.service';
import { nameKind, nameMemoryKey } from './cleanup.util';

const USER = 'user-1';
const p2002 = () => new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });

function makePrisma() {
  return {
    resolveUserId: jest.fn().mockResolvedValue(USER),
    transaction: {
      groupBy: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      update: jest.fn().mockResolvedValue({}),
    },
    category: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'food', name: 'Food & Dining', icon: '🍔' },
        { id: 'groc', name: 'Groceries', icon: '🛒' },
        { id: 'other', name: 'Other', icon: '📦' },
      ]),
      findUnique: jest.fn().mockResolvedValue({ id: 'food' }),
    },
    payeeName: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe('nameKind', () => {
  it('tells real names from UPI IDs and shared fallback labels', () => {
    expect(nameKind('Swiggy')).toBe('ok');
    expect(nameKind('Ravi Kumar')).toBe('ok');
    expect(nameKind('BHIM Cashback')).toBe('ok');
    expect(nameKind('q123456789@ybl')).toBe('raw-id');
    expect(nameKind('shop!okaxis')).toBe('raw-id');
    expect(nameKind('9876543210')).toBe('raw-id');
    expect(nameKind('UPI Payment')).toBe('generic');
    expect(nameKind('  emi AUTO-DEBIT ')).toBe('generic');
    expect(nameKind('Anna Nagar branch')).toBe('generic');
    expect(nameKind('NEFT Transfer')).toBe('generic');
    expect(nameKind('')).toBe('generic');
  });

  it('keys a remembered name by the lowercased, tidied name', () => {
    expect(nameMemoryKey('  Ravi   K ')).toBe('name:ravi k');
  });
});

describe('CleanupService', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let categorizer: { getCategoryId: jest.Mock };
  let service: CleanupService;

  beforeEach(() => {
    prisma = makePrisma();
    categorizer = { getCategoryId: jest.fn().mockReturnValue('other') };
    service = new CleanupService(prisma as any, categorizer as any);
  });

  describe('groups', () => {
    function rows(list: [string, string | null, number, number][]) {
      return list.map(([merchant, categoryId, n, sum]) => ({
        merchant, categoryId, _count: { _all: n }, _sum: { amount: sum }, _max: { date: new Date('2026-12-01') },
      }));
    }

    it('flags UPI-ID names, missing ("Other") categories and mixed categories; leaves clean names alone', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce(rows([
          ['Swiggy', 'food', 10, 2000],
          ['q123456789@ybl', null, 3, 105],
          ['Ravi Kumar', 'other', 2, 500],
          ['Big Bazaar', 'food', 1, 300],
          ['Big Bazaar', 'groc', 4, 1200],
        ]))
        .mockResolvedValueOnce([{ merchant: 'q123456789@ybl', upiId: 'q123456789@ybl' }]);

      const res = await service.groups('clerk');
      const by = Object.fromEntries(res.groups.map(g => [g.merchant, g]));

      expect(by['Swiggy'].issues).toEqual([]);
      expect(by['q123456789@ybl'].issues).toEqual(['raw-name', 'no-category']);
      expect(by['q123456789@ybl'].upiIds).toEqual(['q123456789@ybl']);
      expect(by['Ravi Kumar'].issues).toEqual(['no-category']);
      expect(by['Big Bazaar'].issues).toEqual(['mixed-category']);
      expect(by['Big Bazaar'].count).toBe(5);
      expect(by['Big Bazaar'].categories[0]).toMatchObject({ id: 'groc', count: 4 });
      expect(res.needsAttention).toBe(3);
      expect(res.entries).toBe(10);
      // Flagged groups come first.
      expect(res.groups[res.groups.length - 1].merchant).toBe('Swiggy');
    });

    it('suggests the category the name points to, unless it is already filed there', async () => {
      categorizer.getCategoryId.mockImplementation((m: string) => (m === 'Swiggy Instamart' ? 'groc' : 'food'));
      prisma.transaction.groupBy
        .mockResolvedValueOnce(rows([['Swiggy Instamart', null, 2, 100], ['Zomato', 'food', 1, 50]]))
        .mockResolvedValueOnce([]);
      const res = await service.groups('clerk');
      const by = Object.fromEntries(res.groups.map(g => [g.merchant, g]));
      expect(by['Swiggy Instamart'].suggestedCategoryId).toBe('groc');
      expect(by['Zomato'].suggestedCategoryId).toBeNull();
    });

    it('sends the entries of a shared label like "UPI Payment" so each can be fixed', async () => {
      prisma.transaction.groupBy
        .mockResolvedValueOnce(rows([['UPI Payment', null, 2, 70]]))
        .mockResolvedValueOnce([]);
      prisma.transaction.findMany.mockResolvedValue([{ id: 't1' }, { id: 't2' }]);
      const res = await service.groups('clerk');
      expect(res.groups[0].kind).toBe('generic');
      expect(res.groups[0].rows).toHaveLength(2);
      expect(prisma.transaction.findMany.mock.calls[0][0]).toMatchObject({
        where: { userId: USER, merchant: 'UPI Payment' }, take: 50,
      });
      expect(categorizer.getCategoryId).not.toHaveBeenCalled();
    });
  });

  describe('fix', () => {
    const groupRows = [
      { id: 't1', merchant: 'q123456789@ybl', categoryId: null, upiId: 'q123456789@ybl' },
      { id: 't2', merchant: 'q123456789@ybl', categoryId: 'other', upiId: 'q123456789@ybl' },
    ];

    it('renames and re-files the whole group, returning an undo', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce(groupRows) // the group
        .mockResolvedValueOnce([{ id: 't1' }, { id: 't2' }]); // ownership check
      const res = await service.fix('clerk', { merchant: 'q123456789@ybl', newName: ' Tea shop ', categoryId: 'food' });

      expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
        where: { userId: USER, id: { in: ['t1', 't2'] } },
        data: { merchant: 'Tea shop', categoryId: 'food' },
      });
      expect(prisma.payeeName.upsert).not.toHaveBeenCalled(); // no "remember" tick
      expect(res).toEqual({
        updated: 2, skipped: 0, remembered: 0, rememberFailed: false,
        undo: {
          rows: [
            { id: 't1', merchant: 'q123456789@ybl', categoryId: null, newMerchant: 'Tea shop', newCategoryId: 'food' },
            { id: 't2', merchant: 'q123456789@ybl', categoryId: 'other', newMerchant: 'Tea shop', newCategoryId: 'food' },
          ],
          payees: [],
        },
      });
    });

    it('with "remember": saves the UPI ID, fixes other entries from it, and the undo restores the old memory', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce(groupRows)
        .mockResolvedValueOnce([{ id: 't9', merchant: 'Old name', categoryId: null, upiId: 'q123456789@ybl' }]) // others
        .mockResolvedValueOnce([{ id: 't1' }, { id: 't2' }, { id: 't9' }]);
      prisma.payeeName.findMany.mockResolvedValue([{ upiId: 'q123456789@ybl', name: 'Old name', categoryId: null }]);

      const res = await service.fix('clerk', { merchant: 'q123456789@ybl', newName: 'Tea shop', categoryId: 'food', remember: true });

      expect(prisma.transaction.findMany.mock.calls[1][0].where).toEqual({
        userId: USER, upiId: { in: ['q123456789@ybl'] }, id: { notIn: ['t1', 't2'] }, NOT: { merchant: 'Tea shop' },
      });
      expect(prisma.payeeName.upsert).toHaveBeenCalledWith({
        where: { userId_upiId: { userId: USER, upiId: 'q123456789@ybl' } },
        update: { name: 'Tea shop', categoryId: 'food' },
        create: { userId: USER, upiId: 'q123456789@ybl', name: 'Tea shop', categoryId: 'food' },
      });
      expect(res.updated).toBe(3);
      expect(res.undo.payees).toEqual([{ key: 'q123456789@ybl', name: 'Old name', categoryId: null, newName: 'Tea shop', newCategoryId: 'food' }]);
    });

    it('remembers a real name (no UPI ID) by the name itself', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't1', merchant: 'Murugan S', categoryId: null, upiId: null }])
        .mockResolvedValueOnce([{ id: 't1' }]);
      const res = await service.fix('clerk', { merchant: 'Murugan S', newName: 'Milk (Murugan)', remember: true });
      expect(prisma.payeeName.upsert.mock.calls[0][0].create).toEqual({
        userId: USER, upiId: 'name:murugan s', name: 'Milk (Murugan)', categoryId: null,
      });
      expect(res.undo.payees).toEqual([{ key: 'name:murugan s', name: null, categoryId: null, newName: 'Milk (Murugan)', newCategoryId: null }]);
    });

    it('a second fix of a renamed name also updates the memory that produces it', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't1', merchant: 'Murugan (milk)', categoryId: 'food', upiId: null }])
        .mockResolvedValueOnce([{ id: 't1' }]);
      prisma.payeeName.findMany
        .mockResolvedValueOnce([{ upiId: 'name:murugan s' }]) // memories giving this name
        .mockResolvedValueOnce([{ upiId: 'name:murugan s', name: 'Murugan (milk)', categoryId: 'food' }]);
      const res = await service.fix('clerk', { merchant: 'Murugan (milk)', categoryId: 'groc', remember: true });
      expect(prisma.payeeName.findMany.mock.calls[0][0].where).toEqual({ userId: USER, name: 'Murugan (milk)' });
      const keys = prisma.payeeName.upsert.mock.calls.map((c: any) => c[0].where.userId_upiId.upiId);
      expect(keys).toEqual(['name:murugan (milk)', 'name:murugan s']);
      expect(prisma.payeeName.upsert.mock.calls[1][0].update).toEqual({ name: 'Murugan (milk)', categoryId: 'groc' });
      expect(res.undo.payees[1]).toEqual({ key: 'name:murugan s', name: 'Murugan (milk)', categoryId: 'food', newName: 'Murugan (milk)', newCategoryId: 'groc' });
    });

    it('does not remember by name when every entry has a UPI ID ("Ravi" from ravi@okaxis must not catch ravi@axl)', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't1', merchant: 'Ravi', categoryId: null, upiId: 'ravi@okaxis' }])
        .mockResolvedValueOnce([]) // others
        .mockResolvedValueOnce([{ id: 't1' }]);
      await service.fix('clerk', { merchant: 'Ravi', newName: 'Ravi (rent)', remember: true });
      const keys = prisma.payeeName.upsert.mock.calls.map((c: any) => c[0].where.userId_upiId.upiId);
      expect(keys).toEqual(['ravi@okaxis']);
    });

    it('keeps the undo when saving the memory fails after the entries changed', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't1', merchant: 'Murugan S', categoryId: null, upiId: null }])
        .mockResolvedValueOnce([{ id: 't1' }]);
      prisma.payeeName.upsert.mockRejectedValueOnce(new Error('db blip'));
      const res = await service.fix('clerk', { merchant: 'Murugan S', newName: 'Milk', remember: true });
      expect(res).toMatchObject({ updated: 1, remembered: 0, rememberFailed: true });
      expect(res.undo.rows).toHaveLength(1);
      expect(res.undo.payees).toEqual([]);
    });

    it('re-filing a real name remembers its category for future SMS with that name', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't1', merchant: 'Murugan S', categoryId: 'other', upiId: null }])
        .mockResolvedValueOnce([{ id: 't1' }]);
      await service.fix('clerk', { merchant: 'Murugan S', categoryId: 'food', remember: true });
      expect(prisma.payeeName.upsert.mock.calls[0][0].create).toEqual({ userId: USER, upiId: 'name:murugan s', name: 'Murugan S', categoryId: 'food' });
    });

    it('only re-filing keeps a name remembered earlier', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't1', merchant: 'q1@ybl', categoryId: null, upiId: 'q1@ybl' }])
        .mockResolvedValueOnce([]) // others
        .mockResolvedValueOnce([{ id: 't1' }]);
      prisma.payeeName.findMany.mockResolvedValue([{ upiId: 'q1@ybl', name: 'Tea shop', categoryId: null }]);
      await service.fix('clerk', { merchant: 'q1@ybl', categoryId: 'food', remember: true });
      expect(prisma.transaction.updateMany.mock.calls[0][0].data).toEqual({ categoryId: 'food' });
      expect(prisma.payeeName.upsert.mock.calls[0][0].update).toEqual({ name: 'Tea shop', categoryId: 'food' });
    });

    it('a shared label needs chosen entries, and never remembers the label itself', async () => {
      await expect(service.fix('clerk', { merchant: 'UPI Payment', newName: 'Ravi' })).rejects.toThrow(BadRequestException);

      prisma.transaction.findMany
        .mockResolvedValueOnce([{ id: 't5', merchant: 'UPI Payment', categoryId: null, upiId: null }])
        .mockResolvedValueOnce([{ id: 't5' }]);
      const res = await service.fix('clerk', { merchant: 'UPI Payment', newName: 'Ravi', ids: ['t5'], remember: true });
      expect(prisma.transaction.findMany.mock.calls[0][0].where).toEqual({ userId: USER, merchant: 'UPI Payment', id: { in: ['t5'] } });
      expect(prisma.payeeName.upsert).not.toHaveBeenCalled();
      expect(res.remembered).toBe(0);
    });

    it('rejects an empty change, a missing category, and an unknown name', async () => {
      await expect(service.fix('clerk', { merchant: 'Swiggy', newName: 'Swiggy' })).rejects.toThrow(BadRequestException);
      prisma.category.findUnique.mockResolvedValueOnce(null);
      await expect(service.fix('clerk', { merchant: 'Swiggy', categoryId: 'gone' })).rejects.toThrow(BadRequestException);
      prisma.transaction.findMany.mockResolvedValueOnce([]);
      await expect(service.fix('clerk', { merchant: 'Nobody', newName: 'X' })).rejects.toThrow(NotFoundException);
    });

    it('when a rename would duplicate an existing entry, fixes the rest one by one and counts the skip', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce(groupRows)
        .mockResolvedValueOnce([{ id: 't1' }, { id: 't2' }]);
      prisma.transaction.updateMany.mockRejectedValueOnce(p2002());
      prisma.transaction.update.mockRejectedValueOnce(p2002()).mockResolvedValueOnce({});
      const res = await service.fix('clerk', { merchant: 'q123456789@ybl', newName: 'Tea shop' });
      expect(res.updated).toBe(1);
      expect(res.skipped).toBe(1);
      expect(res.undo.rows.map(r => r.id)).toEqual(['t2']); // only what really changed
      expect(prisma.transaction.update).toHaveBeenCalledWith({ where: { id: 't1', userId: USER }, data: { merchant: 'Tea shop' } });
    });
  });

  describe('undo', () => {
    it('puts names/categories back per batch and restores or removes the memory', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([ // current state: still what the fix set
          { id: 't1', merchant: 'Tea shop', categoryId: 'food' },
          { id: 't2', merchant: 'Tea shop', categoryId: 'food' },
          { id: 't3', merchant: 'Tea shop', categoryId: 'food' },
        ])
        .mockResolvedValueOnce([{ id: 't1' }, { id: 't2' }]) // ownership, batch 1
        .mockResolvedValueOnce([{ id: 't3' }]);              // ownership, batch 2
      prisma.payeeName.findMany.mockResolvedValueOnce([
        { upiId: 'q1@ybl', name: 'Tea shop', categoryId: 'food' },
        { upiId: 'name:ravi', name: 'Tea shop', categoryId: 'food' },
      ]);
      const fixSet = { newMerchant: 'Tea shop', newCategoryId: 'food' };
      const res = await service.undo('clerk', {
        rows: [
          { id: 't1', merchant: 'q1@ybl', categoryId: null, ...fixSet },
          { id: 't2', merchant: 'q1@ybl', ...fixSet },
          { id: 't3', merchant: 'q1@ybl', categoryId: 'other', ...fixSet },
        ],
        payees: [
          { key: 'q1@ybl', name: null, newName: 'Tea shop', newCategoryId: 'food' },
          { key: 'name:ravi', name: 'Ravi', categoryId: 'food', newName: 'Tea shop', newCategoryId: 'food' },
        ],
      });
      expect(prisma.transaction.updateMany).toHaveBeenNthCalledWith(1, {
        where: { userId: USER, id: { in: ['t1', 't2'] } }, data: { merchant: 'q1@ybl', categoryId: null },
      });
      expect(prisma.transaction.updateMany).toHaveBeenNthCalledWith(2, {
        where: { userId: USER, id: { in: ['t3'] } }, data: { merchant: 'q1@ybl', categoryId: 'other' },
      });
      expect(prisma.payeeName.deleteMany).toHaveBeenCalledWith({ where: { userId: USER, upiId: 'q1@ybl' } });
      expect(prisma.payeeName.upsert.mock.calls[0][0].update).toEqual({ name: 'Ravi', categoryId: 'food' });
      expect(res).toEqual({ restored: 3, skipped: 0 });
    });

    it('a late undo leaves entries and memory that changed since the fix', async () => {
      prisma.transaction.findMany
        .mockResolvedValueOnce([
          { id: 't1', merchant: 'Tea shop', categoryId: 'food' },  // untouched since
          { id: 't2', merchant: 'Chai point', categoryId: 'food' }, // renamed again by hand
        ])
        .mockResolvedValueOnce([{ id: 't1' }]);
      prisma.payeeName.findMany.mockResolvedValueOnce([{ upiId: 'k', name: 'Chai point', categoryId: 'food' }]); // a later fix
      const res = await service.undo('clerk', {
        rows: [
          { id: 't1', merchant: 'q1@ybl', newMerchant: 'Tea shop', newCategoryId: 'food' },
          { id: 't2', merchant: 'q1@ybl', newMerchant: 'Tea shop', newCategoryId: 'food' },
        ],
        payees: [{ key: 'k', name: null, newName: 'Tea shop', newCategoryId: 'food' }],
      });
      expect(prisma.transaction.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.transaction.updateMany.mock.calls[0][0].where).toEqual({ userId: USER, id: { in: ['t1'] } });
      expect(prisma.payeeName.deleteMany).not.toHaveBeenCalled();
      expect(res).toEqual({ restored: 1, skipped: 1 });
    });

    it('only touches the user’s own entries', async () => {
      prisma.transaction.findMany.mockResolvedValueOnce([]); // none of these ids are theirs
      const res = await service.undo('clerk', { rows: [{ id: 'someone-elses', merchant: 'X' }], payees: [] });
      expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
      expect(res).toEqual({ restored: 0, skipped: 1 });
    });
  });
});
