/**
 * Tests for the web Money pages ported from mobile: Settlements, Loans,
 * Recurring and the Bank balance chip. A real React Query client is used;
 * only Clerk and the network (apiFetch) are mocked, routed by URL.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import SettlementsManager from '@/app/settlements/SettlementsManager';
import LoansManager from '@/app/loans/LoansManager';
import RecurringManager from '@/app/recurring/RecurringManager';
import BankBalanceChip from '@/components/BankBalanceChip';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
type Routes = Record<string, unknown | ((init?: RequestInit) => unknown)>;

function route(routes: Routes) {
  mockApi.mockImplementation(async (path: string, _t: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = Object.keys(routes).find(k => {
      const [m, p] = k.includes(' ') ? k.split(' ') : ['GET', k];
      return m === method && path.startsWith(p);
    });
    if (!key) throw new Error(`unmocked ${method} ${path}`);
    const v = routes[key];
    return (typeof v === 'function' ? (v as (i?: RequestInit) => unknown)(init) : v) as never;
  });
}

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

const callsTo = (method: string, path: string) =>
  mockApi.mock.calls.filter(([p, , init]) => (init?.method ?? 'GET') === method && p === path);

beforeEach(() => mockApi.mockReset());

// ─── Settlements ────────────────────────────────────────────────────────────

const ravi = {
  id: 's1', personName: 'Ravi', direction: 'SENT', status: 'PENDING', note: null,
  transferredAt: new Date().toISOString(), settledAt: null,
  totalPrincipal: 1500, totalRepaid: 500, outstanding: 1000,
  entries: [
    { id: 'e1', kind: 'PRINCIPAL', amount: 1500, occurredAt: '2026-11-20T10:00:00Z', note: null, transaction: { id: 't1', merchant: 'GPay Ravi', amount: 1500, date: '2026-11-20', type: 'TRANSFER' } },
    { id: 'e2', kind: 'REPAYMENT', amount: 500, occurredAt: '2026-11-25T10:00:00Z', note: null, transaction: null },
  ],
};
const mom = {
  ...ravi, id: 's2', personName: 'Mom', status: 'SETTLED', totalRepaid: 1500, outstanding: 0,
  entries: [ravi.entries[0], { ...ravi.entries[1], amount: 1500 }],
};

describe('Settlements', () => {
  it('shows what is owed, the pending tab and its entries', async () => {
    route({ '/settlements': [ravi, mom], '/transactions': { data: [] } });
    wrap(<SettlementsManager />);
    expect(await screen.findByText('Ravi')).toBeInTheDocument();
    expect(screen.getByText('💸 Owed to me').nextSibling).toHaveTextContent('₹1,000');
    expect(screen.getByText('Pending (1)')).toBeInTheDocument();
    expect(screen.getByText('History (1)')).toBeInTheDocument();
    expect(screen.getByText('GPay Ravi')).toBeInTheDocument();
    expect(screen.queryByText('Mom')).not.toBeInTheDocument(); // settled → History tab
  });

  it('settles in full after confirming, and says the tab moved to History', async () => {
    route({
      '/settlements': [ravi],
      '/transactions': { data: [] },
      'POST /settlements/s1/settle': {},
    });
    wrap(<SettlementsManager />);
    fireEvent.click(await screen.findByText('✅ Settle in full'));
    const dialog = await screen.findByRole('dialog', { name: /Settle in full/ });
    expect(within(dialog).getByText(/Record ₹1,000 received back from Ravi/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('Settle'));
    expect(await screen.findByText(/Ravi paid you back in full/)).toBeInTheDocument();
    expect(callsTo('POST', '/settlements/s1/settle')).toHaveLength(1);
  });

  it('reopens a settled tab from History', async () => {
    route({
      '/settlements': [mom],
      '/transactions': { data: [] },
      'POST /settlements/s2/reopen': { ...mom, status: 'PENDING' },
    });
    wrap(<SettlementsManager />);
    fireEvent.click(await screen.findByText('History (1)'));
    fireEvent.click(screen.getByText('↩ Reopen'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/undoes the last return of ₹1,500/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('Reopen'));
    expect(await screen.findByText('Tab with Mom is back in Pending')).toBeInTheDocument();
  });

  it('creates a tab from a picked transaction, splitting it when only part is on the tab', async () => {
    let body: Record<string, unknown> | undefined;
    route({
      '/settlements': [],
      '/transactions': { data: [{ id: 'tx9', merchant: 'Dinner', amount: 3000, date: '2026-11-30T12:00:00Z', type: 'DEBIT' }] },
      'POST /settlements': (init?: RequestInit) => { body = JSON.parse(String(init?.body)); return { personName: 'Ravi' }; },
    });
    wrap(<SettlementsManager />);
    fireEvent.click(await screen.findByText('＋ New tab'));
    fireEvent.change(screen.getByPlaceholderText(/Ravi, Mom/), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByText('＋ Add from recent transactions'));
    fireEvent.click(await screen.findByText('Dinner'));
    fireEvent.change(screen.getByLabelText('Amount for Dinner'), { target: { value: '1000' } });
    expect(screen.getByText(/₹2,000 stays your expense/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Create tab/));
    expect(await screen.findByText('Tab with Ravi created')).toBeInTheDocument();
    expect(body).toMatchObject({ personName: 'Ravi', direction: 'SENT', principals: [{ amount: 1000, transactionId: 'tx9' }] });
  });
});

// ─── Loans ──────────────────────────────────────────────────────────────────

const homeLoan = {
  id: 'l1', name: 'SBI Home', loanType: 'HOME_LOAN', lender: 'SBI', principalAmount: 100000, interestRate: 12,
  tenure: 12, emiAmount: 8885, emiDay: 5, startDate: '2026-01-01T00:00:00Z', isActive: true, note: null,
  paidEmis: 3, remainingEmis: 9, outstandingBalance: 76000, totalPaid: 26655, progressPercent: 25,
  nextEmiDate: new Date(Date.now() + 3 * 86400000).toISOString(),
};

describe('Loans', () => {
  it('shows totals and the loan card', async () => {
    route({ '/loans': [homeLoan] });
    wrap(<LoansManager />);
    expect(await screen.findByText('SBI Home')).toBeInTheDocument();
    expect(screen.getByText('3/12 EMIs paid (25%)')).toBeInTheDocument();
    expect(screen.getByText('In 3d')).toBeInTheDocument();
  });

  it('previews the EMI with the standard formula', async () => {
    route({ '/loans': [] });
    wrap(<LoansManager />);
    fireEvent.click(await screen.findByText('＋ Add loan'));
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '100000' } });
    fireEvent.change(screen.getByPlaceholderText('8.5'), { target: { value: '12' } });
    fireEvent.change(screen.getByPlaceholderText('180'), { target: { value: '12' } });
    // ₹1,00,000 at 12% for 12 months → ₹8,885
    expect(screen.getByText('Estimated monthly EMI').nextSibling).toHaveTextContent('₹8,885');
  });

  it('pays an EMI linked to the picked bank transaction', async () => {
    route({
      '/loans': [homeLoan],
      '/transactions': { data: [{ id: 'bank1', merchant: 'SBI EMI DEBIT', description: null, amount: 8885, date: '2026-12-05', type: 'DEBIT' }] },
      'POST /loans/l1/pay': { linkResult: { transactionId: 'bank1', autoCreated: false } },
    });
    wrap(<LoansManager />);
    fireEvent.click(await screen.findByText('💳 Pay EMI'));
    expect(await screen.findByText('Likely matches')).toBeInTheDocument();
    fireEvent.click(screen.getByText('SBI EMI DEBIT'));
    expect(await screen.findByText(/linked to your bank transaction/)).toBeInTheDocument();
    expect(JSON.parse(String(callsTo('POST', '/loans/l1/pay')[0][2]?.body))).toEqual({ transactionId: 'bank1' });
  });
});

// ─── Recurring ──────────────────────────────────────────────────────────────

describe('Recurring', () => {
  const rent = { id: 'r1', name: 'Rent', amount: 12000, type: 'DEBIT', frequency: 'MONTHLY', dayOfMonth: 5, dayOfWeek: null, startDate: '2026-01-05', nextDueDate: new Date(Date.now() + 10 * 86400000).toISOString(), isActive: true, note: null, category: null };
  const netflix = { ...rent, id: 'r2', name: 'Netflix', amount: 649, nextDueDate: new Date(Date.now() - 2 * 86400000).toISOString() };

  it('sums monthly bills and lists the soonest due first', async () => {
    route({ '/recurring': [rent, netflix] });
    wrap(<RecurringManager />);
    expect(await screen.findByText('Rent')).toBeInTheDocument();
    expect(screen.getByText('Monthly recurring bills').nextSibling).toHaveTextContent('₹12,649');
    const names = screen.getAllByText(/^(Rent|Netflix)$/).map(n => n.textContent);
    expect(names).toEqual(['Netflix', 'Rent']);
    expect(screen.getByText('Overdue 2d')).toBeInTheDocument();
  });

  it('marks paid without linking when the user skips', async () => {
    route({
      '/recurring': [rent],
      '/transactions': { data: [] },
      'POST /recurring/r1/pay': { linkResult: { transactionId: 'new', autoCreated: true } },
    });
    wrap(<RecurringManager />);
    fireEvent.click(await screen.findByText('✓ Mark paid'));
    fireEvent.click(await screen.findByText(/Skip linking/));
    expect(await screen.findByText(/marked paid and recorded as a new transaction/)).toBeInTheDocument();
    expect(JSON.parse(String(callsTo('POST', '/recurring/r1/pay')[0][2]?.body))).toEqual({});
  });

  const wifi = { ...rent, id: 'w1', name: 'Wi-Fi', amount: 500, variableAmount: true };

  it('shows a varying bill as an estimate', async () => {
    route({ '/recurring': [wifi, rent] });
    wrap(<RecurringManager />);
    expect(await screen.findByText('−≈₹500')).toBeInTheDocument();
    expect(screen.getByText('〰 varies')).toBeInTheDocument();
    expect(screen.getByText(/includes estimates for bills that vary/)).toBeInTheDocument();
  });

  it('asks a varying bill how much it was this time, and sends that amount', async () => {
    route({
      '/recurring': [wifi],
      '/transactions': { data: [] },
      'POST /recurring/w1/pay': { linkResult: { transactionId: 'new', autoCreated: true }, paidAmount: 700 },
    });
    wrap(<RecurringManager />);
    fireEvent.click(await screen.findByText('✓ Mark paid'));
    fireEvent.click(await screen.findByText(/Skip linking/));
    const dialog = await screen.findByRole('dialog', { name: /How much was Wi-Fi this time/ });
    const input = within(dialog).getByLabelText('Amount this time (₹)');
    expect(input).toHaveValue(500);
    fireEvent.change(input, { target: { value: '700' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
    await waitFor(() => expect(callsTo('POST', '/recurring/w1/pay')).toHaveLength(1));
    expect(JSON.parse(String(callsTo('POST', '/recurring/w1/pay')[0][2]?.body))).toEqual({ amount: 700 });
    expect(await screen.findByText(/Next time’s estimate: ₹700/)).toBeInTheDocument();
  });

  it('turns "Changes each time" on when adding a bill', async () => {
    route({ '/recurring': [], '/transactions/categories': [], 'POST /recurring': { id: 'n1' } });
    wrap(<RecurringManager />);
    fireEvent.click(await screen.findByText('＋ Add recurring'));
    fireEvent.change(screen.getByPlaceholderText('e.g. Rent, Netflix, Salary'), { target: { value: 'Electricity' } });
    fireEvent.click(screen.getByRole('button', { name: '〰 Changes each time' }));
    fireEvent.change(screen.getByLabelText('Usual amount (₹)'), { target: { value: '1200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(callsTo('POST', '/recurring')).toHaveLength(1));
    expect(JSON.parse(String(callsTo('POST', '/recurring')[0][2]?.body))).toMatchObject({ name: 'Electricity', amount: 1200, variableAmount: true });
  });
});

// ─── Bank balance chip ──────────────────────────────────────────────────────

describe('BankBalanceChip', () => {
  it('shows the compact total of tracked banks', async () => {
    route({
      '/banks': [
        { id: 'b1', name: 'IOB', color: 'indigo', balance: 100000, balanceAt: new Date().toISOString(), tracked: { current: 120000, change: 20000, counted: 2, unknown: 0 } },
        { id: 'b2', name: 'TMB', color: 'teal', balance: null, balanceAt: null, tracked: null },
      ],
    });
    wrap(<BankBalanceChip />);
    expect(await screen.findByText('₹1.2L')).toBeInTheDocument();
  });

  it('sets a bank balance from the modal', async () => {
    route({
      '/banks': [{ id: 'b2', name: 'TMB', color: 'teal', balance: null, balanceAt: null, tracked: null }],
      'PATCH /banks/b2': {},
    });
    wrap(<BankBalanceChip />);
    fireEvent.click(await screen.findByText('Set ›'));
    fireEvent.click(screen.getByText('Set balance'));
    fireEvent.change(screen.getByPlaceholderText('e.g. 25000'), { target: { value: '25,000' } });
    fireEvent.click(screen.getByText('Save balance'));
    await waitFor(() => expect(callsTo('PATCH', '/banks/b2')).toHaveLength(1));
    expect(JSON.parse(String(callsTo('PATCH', '/banks/b2')[0][2]?.body))).toEqual({ balance: 25000 });
    expect(await screen.findByText('TMB balance set to ₹25,000')).toBeInTheDocument();
  });
});

// ─── UX pass: load errors, Undo deletes, local dates ───────────────────────

describe('Load errors are not empty states', () => {
  it('Loans: a failed load shows Try again (not "No loans tracked"), and retry refetches', async () => {
    let fail = true;
    route({ '/loans': () => { if (fail) throw new Error('down'); return [homeLoan]; } });
    wrap(<LoansManager />);
    expect(await screen.findByText('Couldn’t load your loans')).toBeInTheDocument();
    expect(screen.queryByText('No loans tracked')).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('SBI Home')).toBeInTheDocument();
    expect(callsTo('GET', '/loans')).toHaveLength(2);
  });

  it('Recurring: a failed load shows Try again, not "No recurring transactions"', async () => {
    let fail = true;
    route({ '/recurring': () => { if (fail) throw new Error('down'); return []; } });
    wrap(<RecurringManager />);
    expect(await screen.findByText('Couldn’t load your recurring items')).toBeInTheDocument();
    expect(screen.queryByText('No recurring transactions')).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No recurring transactions')).toBeInTheDocument();
  });

  it('Settlements: a failed load shows Try again, not the how-it-works empty card', async () => {
    route({ '/settlements': () => { throw new Error('down'); }, '/transactions': { data: [] } });
    wrap(<SettlementsManager />);
    expect(await screen.findByText('Couldn’t load your settlements')).toBeInTheDocument();
    expect(screen.queryByText('How Settlements work')).not.toBeInTheDocument();
  });
});

describe('Delete with Undo', () => {
  afterEach(() => { jest.useRealTimers(); });

  it('Loans: hides the loan at once and only deletes after the Undo window', async () => {
    jest.useFakeTimers();
    route({ '/loans': [homeLoan], 'DELETE /loans/l1': {} });
    wrap(<LoansManager />);
    fireEvent.click(await screen.findByLabelText('Delete SBI Home'));
    expect(screen.queryByText('SBI Home')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(callsTo('DELETE', '/loans/l1')).toHaveLength(0);
    await act(async () => { jest.advanceTimersByTime(6000); });
    await waitFor(() => expect(callsTo('DELETE', '/loans/l1')).toHaveLength(1));
  });

  it('Recurring: Undo brings the item back and nothing is deleted', async () => {
    const rent = { id: 'r1', name: 'Rent', amount: 12000, type: 'DEBIT', frequency: 'MONTHLY', dayOfMonth: 5, dayOfWeek: null, startDate: '2026-01-05', nextDueDate: new Date(Date.now() + 10 * 86400000).toISOString(), isActive: true, note: null, category: null };
    jest.useFakeTimers();
    route({ '/recurring': [rent], 'DELETE /recurring/r1': {} });
    wrap(<RecurringManager />);
    fireEvent.click(await screen.findByLabelText('Delete Rent'));
    expect(screen.queryByText('Rent')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Rent')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(callsTo('DELETE', '/recurring/r1')).toHaveLength(0);
  });

  it('Recurring: a failed delete brings the item back with an error', async () => {
    const rent = { id: 'r1', name: 'Rent', amount: 12000, type: 'DEBIT', frequency: 'MONTHLY', dayOfMonth: 5, dayOfWeek: null, startDate: '2026-01-05', nextDueDate: new Date(Date.now() + 10 * 86400000).toISOString(), isActive: true, note: null, category: null };
    jest.useFakeTimers();
    route({ '/recurring': [rent], 'DELETE /recurring/r1': () => { throw new Error('offline'); } });
    wrap(<RecurringManager />);
    fireEvent.click(await screen.findByLabelText('Delete Rent'));
    await act(async () => { jest.advanceTimersByTime(6000); });
    jest.useRealTimers();
    expect(await screen.findByText('Couldn’t delete “Rent”: offline')).toBeInTheDocument();
    expect(await screen.findByText('Rent')).toBeInTheDocument();
  });
});

describe('Settlements linked transaction date', () => {
  it('uses the local (IST) day of the picked transaction, not its UTC day', async () => {
    route({
      '/settlements': [ravi],
      // 19:00 UTC on the 4th is 00:30 IST on the 5th.
      '/transactions': { data: [{ id: 'txl', merchant: 'Late GPay', amount: 400, date: '2027-01-04T19:00:00Z', type: 'CREDIT' }] },
    });
    wrap(<SettlementsManager />);
    fireEvent.click(await screen.findByText('＋ Return'));
    const dialog = await screen.findByRole('dialog', { name: 'Record a return' });
    fireEvent.click(within(dialog).getByText('▼ Pick from recent transactions'));
    fireEvent.click(await within(dialog).findByText('Late GPay'));
    expect(within(dialog).getByLabelText('Date')).toHaveValue('2027-01-05');
  });
});
