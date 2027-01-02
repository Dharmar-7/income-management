/**
 * Tests for the web Savings page features ported from the phone: Goals
 * (list / add / edit / delete / add money), the monthly SIP "+ ₹X/mo" button
 * (with and without linking a bank debit), full investment edit, the SIP field
 * and bank-link on Add investment, and the Coach "Add a goal" deep link.
 * Only Clerk and the network (apiFetch) are mocked, routed by URL.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import SavingsManager from '@/app/savings/SavingsManager';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
type Routes = Record<string, unknown | ((init?: RequestInit) => unknown)>;

// First matching key wins, so list specific paths before their prefixes.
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
  const spy = jest.spyOn(qc, 'invalidateQueries');
  const r = render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
  const invalidated = () => spy.mock.calls.map(c => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  return { ...r, invalidated };
}

const callsTo = (method: string, path: string) =>
  mockApi.mock.calls.filter(([p, , init]) => (init?.method ?? 'GET') === method && p === path);
const bodyOf = (method: string, path: string, i = 0) =>
  JSON.parse(callsTo(method, path)[i][2]!.body as string);

beforeEach(() => mockApi.mockReset());

// ─── Fixtures ────────────────────────────────────────────────────────────────

const emergency = {
  id: 'g1', name: 'Emergency fund', icon: '🚑', targetAmount: 100000, savedAmount: 40000,
  targetDate: '2027-06-30T00:00:00.000Z', note: '6 months of expenses',
  remaining: 60000, percent: 40, reached: false,
};
const trip = {
  id: 'g2', name: 'Goa trip', icon: '🏖️', targetAmount: 20000, savedAmount: 25000,
  targetDate: null, note: null, remaining: 0, percent: 100, reached: true,
};

const nifty = {
  id: 's1', name: 'Nifty SIP', type: 'MUTUAL_FUNDS', investedAmount: 12000, charges: 0,
  currentValue: 13000, sipAmount: 1000, netCost: 12000, gainLoss: 1000, gainPercent: 8.3,
  startDate: '2026-01-05T00:00:00.000Z', maturityDate: null, note: null, platform: null,
};
const fd = {
  ...nifty, id: 's2', name: 'Bank FD', type: 'FIXED_DEPOSIT', sipAmount: null,
  platform: { id: 'p1', name: 'Groww' },
};
const groww = { id: 'p1', name: 'Groww', totalAdded: 50000, note: null, totalInvested: 12000, totalCurrentValue: 13000, balance: 38000 };
const sipDebit = { id: 't9', merchant: 'BSE StarMF', description: null, amount: 1000, date: '2026-12-05', type: 'DEBIT' };

const summary = { totalInvested: 24000, totalCharges: 0, totalNetCost: 24000, totalCurrentValue: 26000, totalGainLoss: 2000, totalGainPercent: 8.3, count: 2 };

function baseRoutes(extra: Routes = {}): Routes {
  return {
    '/savings/summary': summary,
    '/savings/platforms': [groww],
    '/savings': [nifty, fd],
    '/goals': [emergency, trip],
    '/transactions': { data: [sipDebit] },
    ...extra,
  };
}

// ─── Goals ───────────────────────────────────────────────────────────────────

describe('Goals', () => {
  it('lists goals with progress, "to go", target date, and a reached goal', async () => {
    route(baseRoutes());
    wrap(<SavingsManager />);
    const card = await screen.findByTestId('goal-g1');
    expect(within(card).getByText('Emergency fund')).toBeInTheDocument();
    expect(within(card).getByText(/₹60,000 to go · by Jun 2027/)).toBeInTheDocument();
    expect(within(card).getByText('of ₹1,00,000')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(within(card).getByText('40% saved')).toBeInTheDocument();

    const done = screen.getByTestId('goal-g2');
    expect(within(done).getByText('🎉 Reached!')).toBeInTheDocument();
    expect(within(done).queryByText(/to go/)).not.toBeInTheDocument();
    // Over-saved goal: bar is capped at 100 %.
    expect(within(done).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('shows an empty state when there are no goals', async () => {
    route(baseRoutes({ '/goals': [] }));
    wrap(<SavingsManager />);
    expect(await screen.findByText('No goals yet.')).toBeInTheDocument();
  });

  it('adds a goal, guarding missing fields and a zero target', async () => {
    route(baseRoutes({ 'POST /goals': { ...emergency, id: 'g3' } }));
    const { invalidated } = wrap(<SavingsManager />);
    await screen.findByTestId('goal-g1');
    fireEvent.click(screen.getByText('+ Add Goal'));
    const dialog = screen.getByRole('dialog', { name: 'New Goal' });

    fireEvent.click(within(dialog).getByText('Add Goal'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Goal name and target amount are required.');

    fireEvent.change(within(dialog).getByLabelText('Goal Name'), { target: { value: '  New bike ' } });
    fireEvent.change(within(dialog).getByLabelText('Target (₹)'), { target: { value: '0' } });
    fireEvent.click(within(dialog).getByText('Add Goal'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('greater than zero');
    expect(callsTo('POST', '/goals')).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Target (₹)'), { target: { value: '80000' } });
    fireEvent.change(within(dialog).getByLabelText('Saved so far (₹)'), { target: { value: '-5' } });
    fireEvent.click(within(dialog).getByText('Add Goal'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('can’t be negative');

    fireEvent.change(within(dialog).getByLabelText('Saved so far (₹)'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByLabelText('Icon 🚗'));
    fireEvent.change(within(dialog).getByLabelText(/Target Date/), { target: { value: '2027-12-01' } });
    fireEvent.click(within(dialog).getByText('Add Goal'));

    await waitFor(() => expect(callsTo('POST', '/goals')).toHaveLength(1));
    expect(bodyOf('POST', '/goals')).toEqual({
      name: 'New bike', icon: '🚗', targetAmount: 80000, savedAmount: 0, targetDate: '2027-12-01',
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New Goal' })).not.toBeInTheDocument());
    expect(screen.getByText('Goal "New bike" added')).toBeInTheDocument();
    expect(invalidated()).toContain('["goals"]');
  });

  it('edits a goal with PATCH, clearing the date and note', async () => {
    route(baseRoutes({ 'PATCH /goals/g1': emergency }));
    wrap(<SavingsManager />);
    await screen.findByTestId('goal-g1');
    fireEvent.click(screen.getByLabelText('Edit Emergency fund'));
    const dialog = screen.getByRole('dialog', { name: 'Edit Goal' });
    expect(within(dialog).getByLabelText('Goal Name')).toHaveValue('Emergency fund');
    expect(within(dialog).getByLabelText(/Target Date/)).toHaveValue('2027-06-30');

    fireEvent.change(within(dialog).getByLabelText('Target (₹)'), { target: { value: '150000' } });
    fireEvent.change(within(dialog).getByLabelText(/Target Date/), { target: { value: '' } });
    fireEvent.change(within(dialog).getByLabelText(/Note/), { target: { value: '' } });
    fireEvent.click(within(dialog).getByText('Save Goal'));

    await waitFor(() => expect(callsTo('PATCH', '/goals/g1')).toHaveLength(1));
    expect(bodyOf('PATCH', '/goals/g1')).toEqual({
      name: 'Emergency fund', icon: '🚑', targetAmount: 150000, savedAmount: 40000, targetDate: null, note: null,
    });
  });

  it('deletes a goal only after confirming', async () => {
    route(baseRoutes({ 'DELETE /goals/g2': { message: 'Goal deleted.' } }));
    wrap(<SavingsManager />);
    await screen.findByTestId('goal-g2');
    fireEvent.click(screen.getByLabelText('Delete Goa trip'));
    const dialog = screen.getByRole('dialog', { name: /Delete Goal/ });
    expect(dialog).toHaveTextContent('Delete "Goa trip"? This cannot be undone.');
    fireEvent.click(within(dialog).getByText('Cancel'));
    expect(callsTo('DELETE', '/goals/g2')).toHaveLength(0);

    fireEvent.click(screen.getByLabelText('Delete Goa trip'));
    fireEvent.click(within(screen.getByRole('dialog', { name: /Delete Goal/ })).getByText('Delete'));
    await waitFor(() => expect(callsTo('DELETE', '/goals/g2')).toHaveLength(1));
    expect(await screen.findByText('Deleted "Goa trip"')).toBeInTheDocument();
  });

  it('adds and withdraws money, rejecting a zero amount', async () => {
    route(baseRoutes({ 'POST /goals/g1/contribute': { ...emergency, savedAmount: 40500 } }));
    wrap(<SavingsManager />);
    const card = await screen.findByTestId('goal-g1');
    fireEvent.click(within(card).getByText('+ Add money'));
    let dialog = screen.getByRole('dialog', { name: 'Add to “Emergency fund”' });
    fireEvent.click(within(dialog).getByText('Add money'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('greater than zero');
    expect(callsTo('POST', '/goals/g1/contribute')).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Amount (₹)'), { target: { value: '500' } });
    fireEvent.click(within(dialog).getByText('Add money'));
    await waitFor(() => expect(callsTo('POST', '/goals/g1/contribute')).toHaveLength(1));
    expect(bodyOf('POST', '/goals/g1/contribute')).toEqual({ amount: 500 });
    expect(await screen.findByText('Added ₹500 to "Emergency fund"')).toBeInTheDocument();

    fireEvent.click(within(screen.getByTestId('goal-g1')).getByText('+ Add money'));
    dialog = screen.getByRole('dialog', { name: 'Add to “Emergency fund”' });
    fireEvent.change(within(dialog).getByLabelText('Amount (₹)'), { target: { value: '200' } });
    fireEvent.click(within(dialog).getByText('Withdraw'));
    await waitFor(() => expect(callsTo('POST', '/goals/g1/contribute')).toHaveLength(2));
    expect(bodyOf('POST', '/goals/g1/contribute', 1)).toEqual({ amount: -200 });
  });

  it('celebrates when a contribution reaches the goal', async () => {
    route(baseRoutes({ 'POST /goals/g1/contribute': { ...emergency, savedAmount: 100000, remaining: 0, percent: 100, reached: true } }));
    wrap(<SavingsManager />);
    fireEvent.click(within(await screen.findByTestId('goal-g1')).getByText('+ Add money'));
    const dialog = screen.getByRole('dialog', { name: 'Add to “Emergency fund”' });
    fireEvent.change(within(dialog).getByLabelText('Amount (₹)'), { target: { value: '60000' } });
    fireEvent.click(within(dialog).getByText('Add money'));
    expect(await screen.findByText('🎉 "Emergency fund" reached!')).toBeInTheDocument();
  });

  it('shows the server error when saving a goal fails', async () => {
    route(baseRoutes({ 'POST /goals': () => { throw new Error('targetAmount must be a positive number'); } }));
    wrap(<SavingsManager />);
    await screen.findByTestId('goal-g1');
    fireEvent.click(screen.getByText('+ Add Goal'));
    const dialog = screen.getByRole('dialog', { name: 'New Goal' });
    fireEvent.change(within(dialog).getByLabelText('Goal Name'), { target: { value: 'Car' } });
    fireEvent.change(within(dialog).getByLabelText('Target (₹)'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByText('Add Goal'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('targetAmount must be a positive number');
    expect(screen.getByRole('dialog', { name: 'New Goal' })).toBeInTheDocument();
  });

  it('opens the add-goal modal straight away from the Coach deep link', async () => {
    route(baseRoutes());
    wrap(<SavingsManager autoOpenAddGoal />);
    expect(screen.getByRole('dialog', { name: 'New Goal' })).toBeInTheDocument();
    expect(document.getElementById('goals')).not.toBeNull();
  });
});

// ─── SIP contribute ──────────────────────────────────────────────────────────

describe('SIP contribution', () => {
  it('shows "+ ₹X/mo" only on investments with a SIP', async () => {
    route(baseRoutes());
    wrap(<SavingsManager />);
    expect(await screen.findByText('+ ₹1,000/mo')).toBeInTheDocument();
    expect(screen.getAllByText(/\/mo$/)).toHaveLength(1); // the FD has no SIP
  });

  it('links the picked bank debit and says it was counted as an investment', async () => {
    route(baseRoutes({
      'POST /savings/s1/contribute': { contributed: 1000, linkResult: { transactionId: 't9', reclassified: true } },
    }));
    const { invalidated } = wrap(<SavingsManager />);
    fireEvent.click(await screen.findByText('+ ₹1,000/mo'));
    const picker = screen.getByRole('dialog', { name: 'Add contribution — link a transaction' });
    expect(picker).toHaveTextContent('₹1,000 · Nifty SIP');
    expect(await within(picker).findByText('Likely matches')).toBeInTheDocument(); // same-amount debit pinned
    fireEvent.click(within(picker).getByText('BSE StarMF'));

    await waitFor(() => expect(callsTo('POST', '/savings/s1/contribute')).toHaveLength(1));
    expect(bodyOf('POST', '/savings/s1/contribute')).toEqual({ transactionId: 't9' });
    expect(await screen.findByText(/^Linked ✅ Added ₹1,000 to "Nifty SIP"/)).toBeInTheDocument();
    const keys = invalidated();
    expect(keys).toEqual(expect.arrayContaining(['["savings-list"]', '["savings-summary"]', '["dashboard"]', '["transactions"]']));
  });

  it('records the contribution without a link when skipped', async () => {
    route(baseRoutes({
      'POST /savings/s1/contribute': { contributed: 1000, linkResult: { transactionId: null, reclassified: false } },
    }));
    const { invalidated } = wrap(<SavingsManager />);
    fireEvent.click(await screen.findByText('+ ₹1,000/mo'));
    fireEvent.click(screen.getByText(/Skip linking/));
    await waitFor(() => expect(callsTo('POST', '/savings/s1/contribute')).toHaveLength(1));
    expect(bodyOf('POST', '/savings/s1/contribute')).toEqual({});
    expect(await screen.findByText('Added ✅ ₹1,000 to "Nifty SIP".')).toBeInTheDocument();
    expect(invalidated()).not.toContain('["transactions"]');
  });

  it('shows an error toast when the contribution fails', async () => {
    route(baseRoutes({ 'POST /savings/s1/contribute': () => { throw new Error('No SIP amount is set'); } }));
    wrap(<SavingsManager />);
    fireEvent.click(await screen.findByText('+ ₹1,000/mo'));
    fireEvent.click(screen.getByText(/Skip linking/));
    expect(await screen.findByText('Could not add contribution: No SIP amount is set')).toBeInTheDocument();
  });
});

// ─── Investments: full edit + add ────────────────────────────────────────────

describe('Investment add / edit', () => {
  it('fully edits an investment with PATCH', async () => {
    route(baseRoutes({ 'PATCH /savings/s2': fd }));
    wrap(<SavingsManager />);
    fireEvent.click(await screen.findByLabelText('Edit Bank FD'));
    const dialog = screen.getByRole('dialog', { name: 'Edit Bank FD' });
    expect(within(dialog).getByLabelText('Investment Name')).toHaveValue('Bank FD');
    expect(within(dialog).getByText(/Groww/).closest('button')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(within(dialog).getByLabelText('Investment Name'), { target: { value: 'SBI FD' } });
    fireEvent.click(within(dialog).getByText(/Recurring Deposit/));
    fireEvent.change(within(dialog).getByLabelText('Invested (₹)'), { target: { value: '15000' } });
    fireEvent.change(within(dialog).getByLabelText('Charges (₹)'), { target: { value: '50' } });
    fireEvent.change(within(dialog).getByLabelText('Current Value (₹)'), { target: { value: '15500' } });
    fireEvent.change(within(dialog).getByLabelText(/Monthly Deposit/), { target: { value: '2000' } });
    fireEvent.change(within(dialog).getByLabelText(/Maturity Date/), { target: { value: '2029-01-05' } });
    fireEvent.click(within(dialog).getByText('No platform'));
    fireEvent.change(within(dialog).getByLabelText(/Note/), { target: { value: 'Auto-renew' } });
    // No bank link when editing.
    expect(within(dialog).queryByText(/Pick a transaction/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('Save Changes'));

    await waitFor(() => expect(callsTo('PATCH', '/savings/s2')).toHaveLength(1));
    expect(bodyOf('PATCH', '/savings/s2')).toEqual({
      name: 'SBI FD', type: 'RECURRING_DEPOSIT', investedAmount: 15000, charges: 50, currentValue: 15500,
      sipAmount: 2000, startDate: '2026-01-05', maturityDate: '2029-01-05', platformId: null, note: 'Auto-renew',
    });
  });

  it('clears the SIP with 0 when its field is emptied on edit', async () => {
    route(baseRoutes({ 'PATCH /savings/s1': nifty }));
    wrap(<SavingsManager />);
    fireEvent.click(await screen.findByLabelText('Edit Nifty SIP'));
    const dialog = screen.getByRole('dialog', { name: 'Edit Nifty SIP' });
    expect(within(dialog).getByLabelText(/Monthly SIP/)).toHaveValue(1000);
    fireEvent.change(within(dialog).getByLabelText(/Monthly SIP/), { target: { value: '' } });
    fireEvent.click(within(dialog).getByText('Save Changes'));
    await waitFor(() => expect(callsTo('PATCH', '/savings/s1')).toHaveLength(1));
    expect(bodyOf('PATCH', '/savings/s1')).toMatchObject({ sipAmount: 0, maturityDate: null, note: null });
  });

  it('adds an investment with a SIP amount and a linked bank debit', async () => {
    route(baseRoutes({ 'POST /savings': { ...nifty, id: 's3' } }));
    const { invalidated } = wrap(<SavingsManager />);
    await screen.findByText('Nifty SIP');
    fireEvent.click(screen.getByText('+ Add Investment'));
    const dialog = screen.getByRole('dialog', { name: 'Add Investment' });

    fireEvent.change(within(dialog).getByLabelText('Investment Name'), { target: { value: 'Midcap fund' } });
    fireEvent.change(within(dialog).getByLabelText('Invested (₹)'), { target: { value: '1000' } });
    expect(within(dialog).getByLabelText('Current Value (₹)')).toHaveValue(1000); // defaults to invested
    fireEvent.change(within(dialog).getByLabelText(/Monthly SIP/), { target: { value: '1000' } });
    fireEvent.change(within(dialog).getByLabelText('Start Date'), { target: { value: '2026-12-05' } });

    fireEvent.click(within(dialog).getByText(/Pick a transaction/));
    const picker = screen.getByRole('dialog', { name: 'Link the funding transaction' });
    fireEvent.click(await within(picker).findByText('BSE StarMF'));
    expect(within(dialog).getByText('BSE StarMF')).toBeInTheDocument(); // linked chip

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Investment' }));
    await waitFor(() => expect(callsTo('POST', '/savings')).toHaveLength(1));
    expect(bodyOf('POST', '/savings')).toEqual({
      name: 'Midcap fund', type: 'MUTUAL_FUNDS', investedAmount: 1000, charges: 0, currentValue: 1000,
      sipAmount: 1000, startDate: '2026-12-05', transactionId: 't9',
    });
    await waitFor(() => expect(invalidated()).toContain('["transactions"]'));
  });

  it('keeps current value in step with invested + charges as you type, until you set it yourself', async () => {
    route(baseRoutes({}));
    wrap(<SavingsManager />);
    await screen.findByText('Nifty SIP');
    fireEvent.click(screen.getByText('+ Add Investment'));
    const dialog = screen.getByRole('dialog', { name: 'Add Investment' });
    const invested = within(dialog).getByLabelText('Invested (₹)');
    const current = within(dialog).getByLabelText('Current Value (₹)');
    for (const v of ['5', '50', '500', '5000', '50000']) fireEvent.change(invested, { target: { value: v } });
    expect(current).toHaveValue(50000); // not stuck on the first keystroke (5)
    fireEvent.change(within(dialog).getByLabelText('Charges (₹)'), { target: { value: '20' } });
    expect(current).toHaveValue(50020);
    fireEvent.change(current, { target: { value: '52000' } });
    fireEvent.change(invested, { target: { value: '60000' } });
    expect(current).toHaveValue(52000); // the user's own value is kept
  });

  it('does not send a bank link for a wallet-funded investment', async () => {
    route(baseRoutes({ 'POST /savings': { ...fd, id: 's4' } }));
    wrap(<SavingsManager />);
    await screen.findByText('Nifty SIP');
    fireEvent.click(screen.getByText('+ Add Investment'));
    const dialog = screen.getByRole('dialog', { name: 'Add Investment' });
    fireEvent.change(within(dialog).getByLabelText('Investment Name'), { target: { value: 'Index ETF' } });
    fireEvent.change(within(dialog).getByLabelText('Invested (₹)'), { target: { value: '500' } });
    fireEvent.click(within(dialog).getByText(/^Groww/));
    expect(within(dialog).getByText(/Funded from your wallet balance/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Pick a transaction/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Investment' }));
    await waitFor(() => expect(callsTo('POST', '/savings')).toHaveLength(1));
    const body = bodyOf('POST', '/savings');
    expect(body.platformId).toBe('p1');
    expect(body.transactionId).toBeUndefined();
    expect(body.sipAmount).toBeUndefined();
  });

  it('validates the add-investment form', async () => {
    route(baseRoutes());
    wrap(<SavingsManager />);
    await screen.findByText('Nifty SIP');
    fireEvent.click(screen.getByText('+ Add Investment'));
    const dialog = screen.getByRole('dialog', { name: 'Add Investment' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Investment' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('required');

    fireEvent.change(within(dialog).getByLabelText('Investment Name'), { target: { value: 'X' } });
    fireEvent.change(within(dialog).getByLabelText('Invested (₹)'), { target: { value: '0' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Investment' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('greater than zero');

    fireEvent.change(within(dialog).getByLabelText('Invested (₹)'), { target: { value: '100' } });
    fireEvent.change(within(dialog).getByLabelText(/Monthly SIP/), { target: { value: '-1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Investment' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('can’t be negative');
    expect(callsTo('POST', '/savings')).toHaveLength(0);
  });

  it('links the bank transfer when adding a platform', async () => {
    route(baseRoutes({ 'POST /savings/platforms': groww }));
    const { invalidated } = wrap(<SavingsManager />);
    await screen.findByText('Nifty SIP');
    fireEvent.click(screen.getByText('+ Add Platform'));
    fireEvent.change(screen.getByPlaceholderText('e.g. Groww, Zerodha, Post Office'), { target: { value: 'Zerodha' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. 5000'), { target: { value: '1000' } });
    fireEvent.click(screen.getByText(/Pick a transaction/));
    const picker = screen.getByRole('dialog', { name: 'Link the bank transfer' });
    fireEvent.click(await within(picker).findByText('BSE StarMF'));
    fireEvent.click(screen.getByRole('button', { name: 'Add Platform' }));
    await waitFor(() => expect(callsTo('POST', '/savings/platforms')).toHaveLength(1));
    expect(bodyOf('POST', '/savings/platforms')).toEqual({ name: 'Zerodha', totalAdded: 1000, transactionId: 't9' });
    await waitFor(() => expect(invalidated()).toContain('["transactions"]'));
  });
});

// ─── UX pass: load errors, no browser confirm(), Undo ───────────────────────

describe('Savings load errors and deletes', () => {
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('a failed list shows Try again instead of the empty states, and retry refetches', async () => {
    let fail = true;
    const maybe = (v: unknown) => () => { if (fail) throw new Error('down'); return v; };
    route({
      '/savings/summary': summary,
      '/savings/platforms': maybe([groww]),
      '/savings': maybe([nifty]),
      '/goals': [],
    });
    wrap(<SavingsManager />);
    expect(await screen.findByText('Couldn’t load your investments')).toBeInTheDocument();
    expect(screen.getByText('Couldn’t load your platforms')).toBeInTheDocument();
    expect(screen.queryByText(/No platforms yet/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No investments yet/)).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(within(screen.getByText('Couldn’t load your investments').closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Nifty SIP')).toBeInTheDocument();
  });

  it('deletes an investment with Undo and never calls window.confirm', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
    jest.useFakeTimers();
    route(baseRoutes({ 'DELETE /savings/s2': {} }));
    wrap(<SavingsManager />);
    fireEvent.click(await screen.findByLabelText('Delete Bank FD'));
    expect(screen.queryByText('Bank FD')).not.toBeInTheDocument();
    expect(screen.getByText('Deleted “Bank FD”')).toBeInTheDocument();
    expect(callsTo('DELETE', '/savings/s2')).toHaveLength(0);
    await act(async () => { jest.advanceTimersByTime(6000); });
    await waitFor(() => expect(callsTo('DELETE', '/savings/s2')).toHaveLength(1));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('deleting a platform asks in a dialog (not window.confirm) before deleting', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
    route(baseRoutes({ 'DELETE /savings/platforms/': {} }));
    wrap(<SavingsManager />);
    fireEvent.click(await screen.findByLabelText(`Delete ${groww.name}`));
    const dialog = screen.getByRole('dialog', { name: /Delete platform/ });
    expect(callsTo('DELETE', `/savings/platforms/${groww.id}`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo('DELETE', `/savings/platforms/${groww.id}`)).toHaveLength(1));
    expect(await screen.findByText(`Deleted “${groww.name}”`)).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
