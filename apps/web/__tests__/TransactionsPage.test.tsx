/**
 * Tests for the web Transactions page: filter chips → query string, the
 * totals line, day grouping, delete (any source), banks, ?add=… and the
 * "Fix names" pill. Clerk and apiFetch are mocked; routes match by prefix,
 * so specific paths come first.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import TransactionList from '@/app/transactions/TransactionList';
import TransactionDetail from '@/app/transactions/[id]/TransactionDetail';
import { dayLabel, periodRange } from '@/app/transactions/txFilters';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
}));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
type Routes = Record<string, unknown | ((init?: RequestInit, path?: string) => unknown)>;

function route(routes: Routes) {
  mockApi.mockImplementation(async (path: string, _t: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = Object.keys(routes).find(k => {
      const [m, p] = k.includes(' ') ? k.split(' ') : ['GET', k];
      return m === method && path.startsWith(p);
    });
    if (!key) throw new Error(`unmocked ${method} ${path}`);
    const v = routes[key];
    return (typeof v === 'function' ? (v as (i?: RequestInit, p?: string) => unknown)(init, path) : v) as never;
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
const listCalls = () =>
  mockApi.mock.calls
    .filter(([p, , init]) => (init?.method ?? 'GET') === 'GET' && p.startsWith('/transactions?'))
    .map(([p]) => new URLSearchParams(p.split('?')[1]));
const lastList = () => listCalls()[listCalls().length - 1];

const daysAgo = (n: number, hour = 12) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, hour).toISOString();
};

const CATS = [{ id: 'food', name: 'Food', icon: '🍔' }];
const BANKS = [
  { id: 'b1', name: 'IOB', color: '#6366f1', transactionCount: 34, lastTransactionAt: '2026-12-12T10:00:00Z' },
  { id: 'b2', name: 'TMB', color: 'teal', transactionCount: 0, lastTransactionAt: null },
];
const TXS = [
  { id: 't1', merchant: 'Swiggy', amount: 250, date: daysAgo(0), type: 'DEBIT', source: 'SMS', description: 'dinner', category: CATS[0], bank: { id: 'b1', name: 'IOB', color: '#6366f1' } },
  { id: 't2', merchant: 'Salary', amount: 50000, date: daysAgo(1), type: 'CREDIT', source: 'MANUAL', description: null, category: null, bank: null },
  { id: 't3', merchant: 'Shop', amount: 900, date: daysAgo(10), type: 'DEBIT', source: 'STATEMENT', description: null, category: null, bank: null },
];
const page = (data = TXS, totals: unknown = { DEBIT: { amount: 1150, count: 2 }, CREDIT: { amount: 50000, count: 1 } }) => ({
  data, meta: { total: data.length, page: 1, limit: 20, totalPages: 1, totals },
});

function routes(extra: Routes = {}): Routes {
  // Overrides keep the base key's position (specific paths stay first).
  return {
    '/transactions/cleanup': { groups: [], needsAttention: 0, entries: 0 },
    '/transactions/categories': CATS,
    '/transactions?': page(),
    '/banks': BANKS,
    ...extra,
  };
}

beforeEach(() => {
  mockApi.mockReset();
  mockPush.mockReset();
  localStorage.clear();
});

describe('Transactions filters', () => {
  it('builds the query from source, bank, period and sort chips', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    let q = lastList();
    expect(q.get('sortBy')).toBe('date');
    expect(q.get('sortOrder')).toBe('desc');
    expect(q.get('totals')).toBe('1');
    expect(q.get('source')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '📩 SMS' }));
    await waitFor(() => expect(lastList().get('source')).toBe('SMS'));

    fireEvent.click(within(screen.getByRole('group', { name: 'Bank' })).getByRole('button', { name: /IOB/ }));
    await waitFor(() => expect(lastList().get('bankId')).toBe('b1'));
    expect(lastList().get('source')).toBe('SMS'); // filters combine
    fireEvent.click(screen.getByRole('button', { name: 'No bank' }));
    await waitFor(() => expect(lastList().get('bankId')).toBe('none'));

    fireEvent.click(screen.getByRole('button', { name: 'Last month' }));
    await waitFor(() => expect(lastList().get('dateFrom')).not.toBeNull());
    const now = new Date();
    q = lastList();
    expect(q.get('dateFrom')).toBe(new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString());
    expect(q.get('dateTo')).toBe(new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).toISOString());

    fireEvent.click(screen.getByRole('button', { name: '📈 Biggest' }));
    await waitFor(() => expect(lastList().get('sortBy')).toBe('amount'));
    expect(lastList().get('sortOrder')).toBe('desc');
    fireEvent.click(screen.getByRole('button', { name: 'Oldest' }));
    await waitFor(() => expect(lastList().get('sortOrder')).toBe('asc'));
    expect(lastList().get('sortBy')).toBe('date');

    fireEvent.click(screen.getByRole('button', { name: 'All time' }));
    await waitFor(() => expect(lastList().get('dateFrom')).toBeNull());
  });

  it('period ranges are whole local days, end inclusive', () => {
    const now = new Date(2026, 1, 14, 9); // 14 Feb 2026
    expect(periodRange('month', now)).toEqual({ from: new Date(2026, 1, 1), to: new Date(2026, 1, 28, 23, 59, 59, 999) });
    expect(periodRange('last-month', now)!.from).toEqual(new Date(2026, 0, 1));
    expect(periodRange('3m', now)!.from).toEqual(new Date(2025, 11, 1));
    expect(periodRange('year', now)).toEqual({ from: new Date(2026, 0, 1), to: new Date(2026, 11, 31, 23, 59, 59, 999) });
    expect(periodRange('all', now)).toBeNull();
    expect(dayLabel(new Date(2026, 1, 9, 10).toISOString(), now)).toBe('Mon, 9 Feb');
    expect(dayLabel(new Date(2025, 11, 22, 10).toISOString(), now)).toMatch(/22 Dec,? 2025/);
  });

  it('shows the count, the totals line, and searches', async () => {
    route(routes());
    wrap(<TransactionList />);
    expect(await screen.findByTestId('tx-totals')).toHaveTextContent('Spent ₹1,150 · Received ₹50,000 · 3 entries');
    expect(screen.getByTestId('tx-count')).toHaveTextContent('3 transactions');

    fireEvent.change(screen.getByLabelText('Search merchant'), { target: { value: 'swig' } });
    await waitFor(() => expect(lastList().get('search')).toBe('swig'));
    expect(await screen.findByText('3 transactions matching "swig"')).toBeInTheDocument();
  });

  it('groups by day with Today / Yesterday when sorted by date, flat when by amount', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: dayLabel(TXS[2].date) })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Today' })).getByText('Swiggy')).toBeInTheDocument();
    // Note line and bank stripe
    expect(screen.getByText('💬 dinner')).toBeInTheDocument();
    expect(screen.getAllByTestId('bank-stripe')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: '📉 Smallest' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Today' })).not.toBeInTheDocument());
    expect(await screen.findAllByTestId('tx-row')).toHaveLength(3);
  });

  it('shows a source-specific empty hint', async () => {
    route(routes({ '/transactions?': page([], {}) }));
    wrap(<TransactionList />);
    expect(await screen.findByText('No transactions found.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '📩 SMS' }));
    expect(await screen.findByText(/No SMS transactions yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '📄 Statement' }));
    expect(await screen.findByText(/No statement imports yet/)).toBeInTheDocument();
    expect(screen.getByTestId('tx-count')).toHaveTextContent('0 transactions');
  });
});

describe('Delete', () => {
  // Deletes wait out an Undo window before reaching the server.
  afterEach(() => { jest.useRealTimers(); });
  const bulkCalls = () => mockApi.mock.calls.filter(([p, , i]) => i?.method === 'POST' && p === '/transactions/bulk-delete');
  const anyDelete = () => mockApi.mock.calls.filter(([, , i]) => i?.method === 'DELETE' || i?.method === 'POST');

  it('🗑️ hides the row at once and only deletes on the server after the Undo window', async () => {
    jest.useFakeTimers();
    route(routes({ 'DELETE /transactions/': { message: 'Transaction deleted.' } }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Swiggy' }));
    expect(screen.queryByText('Swiggy')).not.toBeInTheDocument();
    expect(screen.getByText(/Deleted “Swiggy” · re-importing the same statement may bring it back/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(callsTo('DELETE', '/transactions/t1')).toHaveLength(0); // not yet

    await act(async () => { jest.advanceTimersByTime(6000); });
    await waitFor(() => expect(callsTo('DELETE', '/transactions/t1')).toHaveLength(1));
  });

  it('Undo brings the row back and nothing is deleted; manual rows have no re-import note', async () => {
    jest.useFakeTimers();
    route(routes({ 'DELETE /transactions/': { message: 'ok' } }));
    wrap(<TransactionList />);
    await screen.findByText('Salary');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Salary' }));
    expect(screen.getByText('Deleted “Salary”')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Salary')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(anyDelete()).toHaveLength(0);
  });

  it('Select mode: tick rows (Shift-click = range), delete them in one request, with Undo', async () => {
    jest.useFakeTimers();
    route(routes({ 'POST /transactions/bulk-delete': { deleted: 3 } }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    const bar = screen.getByRole('toolbar', { name: 'Selected transactions' });
    expect(within(bar).getByRole('button', { name: '🗑️ Delete' })).toBeDisabled();
    // In Select mode rows don't link anywhere and the per-row 🗑️ is gone.
    expect(screen.queryByRole('button', { name: 'Delete Swiggy' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Swiggy' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Shop' }), { shiftKey: true });
    expect(screen.getByTestId('selected-count')).toHaveTextContent('3 selected');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Salary' })); // untick one
    expect(screen.getByTestId('selected-count')).toHaveTextContent('2 selected');
    fireEvent.click(screen.getByText('Salary')); // clicking the row itself ticks too
    expect(screen.getByTestId('selected-count')).toHaveTextContent('3 selected');

    fireEvent.click(within(bar).getByRole('button', { name: '🗑️ Delete 3' }));
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument(); // back to normal
    for (const m of ['Swiggy', 'Salary', 'Shop']) expect(screen.queryByText(m)).not.toBeInTheDocument();
    expect(screen.getByText(/Deleted 3 transactions/)).toBeInTheDocument();

    // Undo puts all three back in one go.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    for (const m of ['Swiggy', 'Salary', 'Shop']) expect(screen.getByText(m)).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(bulkCalls()).toHaveLength(0);

    // Again, without Undo: one bulk request once the window closes.
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all 3 shown' }));
    expect(screen.getByRole('button', { name: 'Select none' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '🗑️ Delete 3' }));
    await act(async () => { jest.advanceTimersByTime(7000); });
    expect(bulkCalls()).toHaveLength(0); // still inside the 8 s window
    await act(async () => { jest.advanceTimersByTime(1500); });
    await waitFor(() => expect(bulkCalls()).toHaveLength(1));
    expect(JSON.parse(bulkCalls()[0][2]!.body as string)).toEqual({ ids: ['t1', 't2', 't3'] });
  });

  it('Esc and Cancel leave Select mode; a filter change clears the ticks', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Swiggy' }));
    fireEvent.click(screen.getByRole('button', { name: '📩 SMS' }));
    await waitFor(() => expect(screen.getByTestId('selected-count')).toHaveTextContent('0 selected'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('leaving the page sends a pending delete straight away instead of dropping it', async () => {
    jest.useFakeTimers();
    route(routes({ 'POST /transactions/bulk-delete': { deleted: 2 } }));
    const { unmount } = wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Swiggy' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Shop' }));
    fireEvent.click(screen.getByRole('button', { name: '🗑️ Delete 2' }));
    unmount();
    await waitFor(() => expect(bulkCalls()).toHaveLength(1));
    expect(JSON.parse(bulkCalls()[0][2]!.body as string)).toEqual({ ids: ['t1', 't3'] });
  });

  it('a failed bulk delete says so and brings the rows back', async () => {
    jest.useFakeTimers();
    route(routes({ 'POST /transactions/bulk-delete': () => { throw new Error('500'); } }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all 3 shown' }));
    fireEvent.click(screen.getByRole('button', { name: '🗑️ Delete 3' }));
    await act(async () => { jest.advanceTimersByTime(8000); });
    expect(await screen.findByText('Couldn’t delete 3 of those 3 transactions.')).toBeInTheDocument();
    expect(await screen.findByText('Swiggy')).toBeInTheDocument();
  });

  it('the detail page has Delete too', async () => {
    route({
      'DELETE /transactions/': { message: 'ok' },
      '/transactions/categories': CATS,
      '/transactions/t3': { ...TXS[2], bankId: 'b1', upiId: null },
      '/banks': BANKS,
    });
    wrap(<TransactionDetail id="t3" />);
    await screen.findByText('Shop');
    expect(await screen.findByText('IOB')).toBeInTheDocument(); // bank shown
    fireEvent.click(screen.getByRole('button', { name: '🗑️ Delete transaction' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('may come back');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo('DELETE', '/transactions/t3')).toHaveLength(1));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/transactions'));
  });

  it('the detail edit form saves the picked bank', async () => {
    route({
      'PATCH /transactions/': (init?: RequestInit) => ({ ...TXS[2], ...JSON.parse(init!.body as string) }),
      '/transactions/categories': CATS,
      '/transactions/t3': { ...TXS[2], bankId: null, upiId: null },
      '/banks': BANKS,
    });
    wrap(<TransactionDetail id="t3" />);
    await screen.findByText('Shop');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(within(await screen.findByRole('group', { name: 'Bank' })).getByRole('button', { name: /TMB/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PATCH', '/transactions/t3')).toHaveLength(1));
    expect(JSON.parse(callsTo('PATCH', '/transactions/t3')[0][2]!.body as string).bankId).toBe('b2');
  });
});

describe('Banks', () => {
  it('bank chips show colour, name, last date and count', async () => {
    route(routes());
    wrap(<TransactionList />);
    const iob = await within(await screen.findByRole('group', { name: 'Bank' })).findByRole('button', { name: /IOB/ });
    expect(iob).toHaveTextContent('IOB');
    expect(iob).toHaveTextContent('last 12 Dec · 34');
    expect(screen.getByRole('button', { name: /TMB/ })).toHaveTextContent('last none yet · 0');
  });

  it('counts refunds as received, the same as the phone', async () => {
    route(routes({ '/transactions?': page(TXS, { DEBIT: { amount: 1000, count: 1 }, CREDIT: { amount: 5000, count: 1 }, REFUND: { amount: 200, count: 1 } }) }));
    wrap(<TransactionList />);
    expect(await screen.findByTestId('tx-totals')).toHaveTextContent('Spent ₹1,000 · Received ₹5,200');
  });

  it('drops the bank filter when that bank is deleted', async () => {
    let deleted = false;
    route(routes({
      'DELETE /banks/': () => { deleted = true; return { message: 'Bank deleted.' }; },
      '/banks': () => (deleted ? BANKS.filter(b => b.id !== 'b1') : BANKS),
    }));
    wrap(<TransactionList />);
    const bankGroup = await screen.findByRole('group', { name: 'Bank' });
    fireEvent.click(await within(bankGroup).findByRole('button', { name: /IOB/ }));
    await waitFor(() => expect(lastList().get('bankId')).toBe('b1'));

    fireEvent.click(screen.getByRole('button', { name: '🏦 Manage banks' }));
    const modal = await screen.findByRole('dialog', { name: '🏦 Your banks' });
    fireEvent.click(within(modal).getByRole('button', { name: 'Delete IOB' }));
    const confirm = await screen.findByRole('dialog', { name: '🏦 Delete IOB?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(lastList().get('bankId')).toBeNull());
  });

  it('creates, renames/recolours and deletes a bank', async () => {
    route(routes({
      'POST /banks': { id: 'b3', name: 'SBI', color: '#ef4444' },
      'PATCH /banks/': { id: 'b1', name: 'IOB Savings', color: '#22c55e' },
      'DELETE /banks/': { message: 'Bank deleted.' },
    }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '🏦 Manage banks' }));
    let modal = await screen.findByRole('dialog', { name: '🏦 Your banks' });

    // Create
    fireEvent.click(within(modal).getByRole('button', { name: '＋ Add a bank' }));
    fireEvent.change(within(modal).getByLabelText('Bank name'), { target: { value: 'SBI' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Colour #ef4444' }));
    fireEvent.click(within(modal).getByRole('button', { name: 'Add bank' }));
    await waitFor(() => expect(callsTo('POST', '/banks')).toHaveLength(1));
    expect(JSON.parse(callsTo('POST', '/banks')[0][2]!.body as string)).toEqual({ name: 'SBI', color: '#ef4444' });

    // Rename + recolour
    modal = screen.getByRole('dialog', { name: '🏦 Your banks' });
    fireEvent.click(within(modal).getByRole('button', { name: 'Edit IOB' }));
    const input = within(modal).getByLabelText('Bank name') as HTMLInputElement;
    expect(input.value).toBe('IOB');
    fireEvent.change(input, { target: { value: 'IOB Savings' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Colour #22c55e' }));
    fireEvent.click(within(modal).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PATCH', '/banks/b1')).toHaveLength(1));
    expect(JSON.parse(callsTo('PATCH', '/banks/b1')[0][2]!.body as string)).toEqual({ name: 'IOB Savings', color: '#22c55e' });

    // Delete (with confirm)
    fireEvent.click(within(modal).getByRole('button', { name: 'Delete IOB' }));
    const confirm = await screen.findByRole('dialog', { name: '🏦 Delete IOB?' });
    expect(confirm).toHaveTextContent('Its 34 transactions stay');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(callsTo('DELETE', '/banks/b1')).toHaveLength(1));
  });
});

describe('Add', () => {
  it('?add=income opens the Add form with Income picked and a bank field', async () => {
    route(routes({ 'POST /transactions': { id: 'new' } }));
    wrap(<TransactionList initialAdd="CREDIT" />);
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' });
    expect(within(dialog).getByText('Received from')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByPlaceholderText('0.00'), { target: { value: '1200' } });
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. Salary'), { target: { value: 'Freelance' } });
    fireEvent.click(within(await within(dialog).findByRole('group', { name: 'Bank' })).getByRole('button', { name: /IOB/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Transaction' }));
    await waitFor(() => expect(callsTo('POST', '/transactions')).toHaveLength(1));
    const body = JSON.parse(callsTo('POST', '/transactions')[0][2]!.body as string);
    expect(body).toMatchObject({ type: 'CREDIT', amount: 1200, merchant: 'Freelance', bankId: 'b1' });
  });
});

describe('Bank reminders', () => {
  it('Add with no bank asks "Which bank?" — clicking a bank saves with it', async () => {
    route(routes({ 'POST /transactions': { id: 'new' } }));
    wrap(<TransactionList initialAdd="DEBIT" />);
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' });
    fireEvent.change(within(dialog).getByPlaceholderText('0.00'), { target: { value: '99' } });
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. Electricity Board'), { target: { value: 'Tea' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Transaction' }));
    const ask = await screen.findByRole('dialog', { name: '🏦 Which bank?' });
    expect(ask).toHaveTextContent('You haven’t picked a bank for this transaction');
    expect(callsTo('POST', '/transactions')).toHaveLength(0);
    fireEvent.click(within(ask).getByRole('button', { name: 'TMB' }));
    await waitFor(() => expect(callsTo('POST', '/transactions')).toHaveLength(1));
    expect(JSON.parse(callsTo('POST', '/transactions')[0][2]!.body as string).bankId).toBe('b2');
  });

  it('…or "Save without a bank" saves with none', async () => {
    route(routes({ 'POST /transactions': { id: 'new' } }));
    wrap(<TransactionList initialAdd="DEBIT" />);
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' });
    fireEvent.change(within(dialog).getByPlaceholderText('0.00'), { target: { value: '99' } });
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. Electricity Board'), { target: { value: 'Tea' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Transaction' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save without a bank' }));
    await waitFor(() => expect(callsTo('POST', '/transactions')).toHaveLength(1));
    expect(JSON.parse(callsTo('POST', '/transactions')[0][2]!.body as string).bankId).toBeUndefined();
  });

  it('Select → 🏦 Set bank tags many at once, with Undo putting the old banks back', async () => {
    route(routes({ 'POST /transactions/bulk-bank': { updated: 2 } }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    expect(screen.getByRole('button', { name: '🏦 Set bank' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Swiggy' })); // on IOB
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Salary' })); // no bank
    fireEvent.click(screen.getByRole('button', { name: '🏦 Set bank' }));
    const ask = await screen.findByRole('dialog', { name: '🏦 Set bank for 2' });
    fireEvent.click(within(ask).getByRole('button', { name: 'TMB' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/bulk-bank')).toHaveLength(1));
    expect(JSON.parse(callsTo('POST', '/transactions/bulk-bank')[0][2]!.body as string)).toEqual({ ids: ['t1', 't2'], bankId: 'b2' });
    expect(await screen.findByText('TMB set on 2 transactions')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

    // Undo: Swiggy back to IOB, Salary back to no bank — one request each.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/bulk-bank')).toHaveLength(3));
    const undo = callsTo('POST', '/transactions/bulk-bank').slice(1).map(c => JSON.parse(c[2]!.body as string));
    expect(undo).toEqual(expect.arrayContaining([{ ids: ['t1'], bankId: 'b1' }, { ids: ['t2'], bankId: null }]));
  });

  it('Set bank → "Remove their bank" clears it', async () => {
    route(routes({ 'POST /transactions/bulk-bank': { updated: 1 } }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: '☑ Select' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Swiggy' }));
    fireEvent.click(screen.getByRole('button', { name: '🏦 Set bank' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove their bank' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/bulk-bank')).toHaveLength(1));
    expect(JSON.parse(callsTo('POST', '/transactions/bulk-bank')[0][2]!.body as string)).toEqual({ ids: ['t1'], bankId: null });
    expect(await screen.findByText('Bank removed on 1 transaction')).toBeInTheDocument();
  });
});

describe('Fix names pill', () => {
  it('counts names needing a look, minus the ones marked fine in this browser', async () => {
    const g = (merchant: string, issues: string[]) => ({
      merchant, count: 1, total: 1, lastDate: null, kind: 'ok', issues, categories: [], suggestedCategoryId: null, upiIds: [],
    });
    localStorage.setItem('velora-cleanup-ok', JSON.stringify({ Amazon: 'mixed-category' }));
    route(routes({
      '/transactions/cleanup': { groups: [g('Amazon', ['mixed-category']), g('X', ['no-category']), g('Y', ['no-category']), g('Z', [])] },
    }));
    wrap(<TransactionList />);
    const pill = await screen.findByRole('link', { name: 'Fix names and categories, 2 need a look' });
    expect(pill).toHaveTextContent('🧹 Fix names · 2');
    expect(pill).toHaveAttribute('href', '/cleanup');
  });
});
