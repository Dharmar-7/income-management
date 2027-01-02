import { RecurringService } from './recurring.service';

// markPaid with fixed vs varying amounts. Prisma is a hand-rolled mock.

function setup(rec: Record<string, unknown>, linkedTx?: { id: string; amount: number }) {
  const prisma = {
    resolveUserId: jest.fn().mockResolvedValue('u1'),
    recurringTransaction: {
      findFirst: jest.fn().mockResolvedValue(rec),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...rec, ...data })),
    },
    transaction: {
      findFirst: jest.fn().mockResolvedValue(linkedTx ?? null),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'new-tx', ...data })),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  return { prisma, service: new RecurringService(prisma as never) };
}

const base = {
  id: 'r1', userId: 'u1', name: 'Wi-Fi', amount: 500, type: 'DEBIT', frequency: 'MONTHLY',
  dayOfMonth: 5, nextDueDate: new Date(2027, 0, 5), categoryId: null,
};

describe('RecurringService.markPaid amounts', () => {
  it('a fixed bill records its own amount and keeps it', async () => {
    const { prisma, service } = setup({ ...base, variableAmount: false });
    const res = await service.markPaid('clerk', 'r1');
    expect(prisma.transaction.create.mock.calls[0][0].data.amount).toBe(500);
    expect(prisma.recurringTransaction.update.mock.calls[0][0].data).not.toHaveProperty('amount');
    expect(res.paidAmount).toBe(500);
  });

  it('a varying bill records this time’s amount and makes it the next estimate', async () => {
    const { prisma, service } = setup({ ...base, variableAmount: true });
    const res = await service.markPaid('clerk', 'r1', { amount: 700 });
    expect(prisma.transaction.create.mock.calls[0][0].data.amount).toBe(700);
    expect(prisma.recurringTransaction.update.mock.calls[0][0].data.amount).toBe(700);
    expect(res.paidAmount).toBe(700);
    expect(res.amount).toBe(700);
  });

  it('a varying bill linked to a bank transaction takes that transaction’s amount', async () => {
    const { prisma, service } = setup({ ...base, variableAmount: true }, { id: 't9', amount: 612 });
    const res = await service.markPaid('clerk', 'r1', { transactionId: 't9', amount: 999 });
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.recurringTransaction.update.mock.calls[0][0].data.amount).toBe(612);
    expect(res.linkResult).toEqual({ transactionId: 't9', autoCreated: false });
  });

  it('a fixed bill can still record a one-off different amount without changing the bill', async () => {
    const { prisma, service } = setup({ ...base, variableAmount: false });
    await service.markPaid('clerk', 'r1', { amount: 650 });
    expect(prisma.transaction.create.mock.calls[0][0].data.amount).toBe(650);
    expect(prisma.recurringTransaction.update.mock.calls[0][0].data).not.toHaveProperty('amount');
  });
});
