import { Prisma, ImportSource, TransactionType } from '@prisma/client';
import { SmsSyncService, istDayBounds } from './sms-sync.service';
import { SmsParserService, RawSms } from './sms-parser.service';

const CLERK_ID = 'clerk_1';
const USER_ID = 'user-1';
const DAY = new Date('2026-05-09T10:00:00.000Z').getTime();

function sms(body: string, offsetMin = 0, address = 'VM-IOBCHN-S'): RawSms {
  return { body, date: DAY + offsetMin * 60_000, address };
}

function makeMockPrisma() {
  return {
    user: {
      findUnique: jest.fn().mockResolvedValue({ id: USER_ID }),
      update: jest.fn().mockResolvedValue({}),
    },
    bank: { findMany: jest.fn().mockResolvedValue([]) },
    payeeName: { findMany: jest.fn().mockResolvedValue([]) },
    category: { findMany: jest.fn().mockResolvedValue([]) },
    transaction: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: 'tx-new' }),
    },
  };
}

describe('SmsSyncService', () => {
  let prisma: ReturnType<typeof makeMockPrisma>;
  let service: SmsSyncService;

  beforeEach(() => {
    prisma = makeMockPrisma();
    const categorizer = { getCategoryId: jest.fn().mockReturnValue(null) };
    service = new SmsSyncService(prisma as any, new SmsParserService(), categorizer as any);
  });

  it('imports two same-amount SMS on the same day as two transactions', async () => {
    const res = await service.sync(CLERK_ID, [
      sms('Rs.20 debited from A/c XX1234 to tea@ybl. UPI Ref 412345678901', 0),
      sms('Rs.20 debited from A/c XX1234 to tea@ybl. UPI Ref 412345678902', 240),
    ]);
    expect(res).toMatchObject({ imported: 2, skipped: 0, failed: 0 });
    expect(prisma.transaction.create).toHaveBeenCalledTimes(2);
    expect(res.importedIds).toEqual(['tx-new', 'tx-new']);
  });

  it('matches same-day amounts within the IST calendar day, not UTC', async () => {
    // 20:00 UTC on 9 May = 01:30 IST on 10 May → the window is IST 10 May.
    await service.sync(CLERK_ID, [{ body: 'Rs.20 debited from A/c XX1234 via UPI', date: Date.parse('2026-05-09T20:00:00Z'), address: 'VM-IOBCHN-S' }]);
    const { date } = prisma.transaction.findMany.mock.calls[0][0].where;
    expect(date.gte.toISOString()).toBe('2026-05-09T18:30:00.000Z');
    expect(date.lte.toISOString()).toBe('2026-05-10T18:29:59.999Z');
  });

  it('istDayBounds covers exactly one IST day', () => {
    const { start, end } = istDayBounds(new Date('2026-05-09T10:00:00Z')); // 15:30 IST 9 May
    expect(start.toISOString()).toBe('2026-05-08T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-05-09T18:29:59.999Z');
  });

  it('only matches same-day amounts against manual/statement entries, not other SMS', async () => {
    await service.sync(CLERK_ID, [sms('Rs.20 debited from A/c XX1234 via UPI', 0)]);
    const where = prisma.transaction.findMany.mock.calls[0][0].where;
    expect(where.source).toEqual({ not: ImportSource.SMS });
    expect(where).toMatchObject({ userId: USER_ID, amount: 20, type: TransactionType.DEBIT });
  });

  it('lets one manual entry absorb only one SMS', async () => {
    prisma.transaction.findMany.mockResolvedValue([{ id: 'manual-1' }]);
    const res = await service.sync(CLERK_ID, [
      sms('Rs.20 debited from A/c XX1234 via UPI', 0),
      sms('Rs.20 debited from A/c XX1234 via UPI', 240),
    ]);
    expect(res).toMatchObject({ imported: 1, skipped: 1 });
  });

  it('skips the same SMS read again', async () => {
    prisma.transaction.findFirst.mockResolvedValue({ id: 'tx-old' });
    const res = await service.sync(CLERK_ID, [sms('Rs.20 debited from A/c XX1234 via UPI')]);
    expect(res).toMatchObject({ imported: 0, skipped: 1 });
  });

  it('skips a transaction whose UPI ref already exists', async () => {
    prisma.transaction.findUnique.mockResolvedValue({ id: 'tx-old' });
    const res = await service.sync(CLERK_ID, [sms('Rs.20 debited from A/c XX1234. UPI Ref 412345678901')]);
    expect(res).toMatchObject({ imported: 0, skipped: 1 });
  });

  it('counts a unique-constraint race as skipped, not failed', async () => {
    prisma.transaction.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    const res = await service.sync(CLERK_ID, [sms('Rs.20 debited from A/c XX1234 via UPI')]);
    expect(res).toMatchObject({ imported: 0, skipped: 1, failed: 0 });
  });

  it('links the transaction to the matching bank by name', async () => {
    prisma.bank.findMany.mockResolvedValue([{ id: 'bank-tmb', name: 'TMB' }, { id: 'bank-iob', name: 'IOB Savings' }]);
    await service.sync(CLERK_ID, [
      sms('Rs.20 debited from A/c XX1234 via UPI', 0, 'VM-IOBCHN-S'),
      sms('Rs.30 debited from A/c XX5678 via UPI', 5, 'JD-TMBANK'),
    ]);
    expect(prisma.transaction.create.mock.calls[0][0].data.bankId).toBe('bank-iob');
    expect(prisma.transaction.create.mock.calls[1][0].data.bankId).toBe('bank-tmb');
  });

  it('leaves bankId unset when no bank matches', async () => {
    prisma.bank.findMany.mockResolvedValue([{ id: 'bank-tmb', name: 'TMB' }]);
    await service.sync(CLERK_ID, [sms('Rs.20 debited from A/c XX1234 via UPI', 0, 'AX-OTHERB')]);
    expect(prisma.transaction.create.mock.calls[0][0].data.bankId).toBeUndefined();
  });

  it('returns ATM debits so the app can offer to add cash', async () => {
    const res = await service.sync(CLERK_ID, [sms('Rs.2,000 withdrawn from A/c XX1234 at ATM')]);
    expect(res.atmTransactions).toEqual([expect.objectContaining({ amount: 2000 })]);
  });

  it('records the sync time', async () => {
    await service.sync(CLERK_ID, []);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { clerkId: CLERK_ID },
      data: { smsSyncedAt: expect.any(Date) },
    });
  });

  describe('remembered names', () => {
    const TMB = 'Your A/c No.XXXX1234 is debited with Rs.35.00 on 16-11-2026 09:05 PM and YESB A/c linked to q123456789@ybl is credited (UPI Ref No.661111111111).Current AVBL bal is Rs.196.12 - TMB';

    it('uses the name and category the user gave that UPI ID', async () => {
      prisma.payeeName.findMany.mockResolvedValue([{ upiId: 'q123456789@ybl', name: 'Tea shop', categoryId: 'cat-food' }]);
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-food' }]);
      await service.sync(CLERK_ID, [sms(TMB, 0, 'JD-TMBANK-S')]);
      expect(prisma.payeeName.findMany.mock.calls[0][0].where).toEqual({ userId: USER_ID, upiId: { in: ['q123456789@ybl'] } });
      expect(prisma.transaction.create.mock.calls[0][0].data).toMatchObject({
        merchant: 'Tea shop', categoryId: 'cat-food', upiId: 'q123456789@ybl', description: 'q123456789@ybl',
      });
    });

    it('ignores a remembered category that no longer exists', async () => {
      prisma.payeeName.findMany.mockResolvedValue([{ upiId: 'q123456789@ybl', name: 'Tea shop', categoryId: 'gone' }]);
      await service.sync(CLERK_ID, [sms(TMB, 0, 'JD-TMBANK-S')]);
      expect(prisma.transaction.create.mock.calls[0][0].data).toMatchObject({ merchant: 'Tea shop', categoryId: undefined });
    });

    it('keeps the parsed name when nothing is remembered', async () => {
      await service.sync(CLERK_ID, [sms(TMB, 0, 'JD-TMBANK-S')]);
      expect(prisma.transaction.create.mock.calls[0][0].data.merchant).toBe('q123456789@ybl');
    });

    it('uses a name remembered for the parsed name, for SMS without a UPI ID', async () => {
      prisma.payeeName.findMany.mockResolvedValue([{ upiId: 'name:murugan s', name: 'Milk (Murugan)', categoryId: 'cat-food' }]);
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-food' }]);
      await service.sync(CLERK_ID, [sms('Your a/c XXXXX12 debited for payee MURUGAN S for Rs. 5.00 on 2026-12-02, ref 633600000000.If not you, report to your bank immediately-IOB.', 5)]);
      expect(prisma.payeeName.findMany.mock.calls[0][0].where).toEqual({ userId: USER_ID, upiId: { in: ['name:murugan s'] } });
      expect(prisma.transaction.create.mock.calls[0][0].data).toMatchObject({ merchant: 'Milk (Murugan)', categoryId: 'cat-food' });
    });

    it('an SMS with a UPI ID is matched by that UPI ID only, never by a name memory', async () => {
      // "Ravikumar" from ravikumar@okaxis must not pick up a memory made for another Ravikumar.
      await service.sync(CLERK_ID, [sms('Your A/c No.XXXX1234 is credited with Rs.80.00 on 03-12-2026 09:26 PM and BARB A/c linked to ravikumar@okaxis is debited (UPI Ref No.670000000001).Current AVBL bal is Rs.246.12 - TMB', 3, 'JD-TMBANK-S')]);
      expect(prisma.payeeName.findMany.mock.calls[0][0].where).toEqual({ userId: USER_ID, upiId: { in: ['ravikumar@okaxis'] } });
    });

    it('never looks up shared fallback labels by name', async () => {
      await service.sync(CLERK_ID, [sms('Rs.100 debited from A/c XX1234 via NEFT on 01-12-2026', 7)]);
      expect(prisma.transaction.create.mock.calls[0][0].data.merchant).toBe('NEFT Transfer');
      expect(prisma.payeeName.findMany).not.toHaveBeenCalled();
    });

    it('treats a re-read SMS as a duplicate even after a rename (no name match needed)', async () => {
      await service.sync(CLERK_ID, [sms(TMB, 0, 'JD-TMBANK-S')]);
      expect(prisma.transaction.findFirst.mock.calls[0][0].where).toEqual({
        userId: USER_ID, amount: 35, date: new Date(DAY), source: ImportSource.SMS,
      });
    });
  });
});
