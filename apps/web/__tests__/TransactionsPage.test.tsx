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
  sessionStorage.clear();
  // Filters live in the URL now: start every test on a clean address.
  window.history.replaceState(null, '', '/transactions');
});

// The panel's open state is a saved browser pref, so it shows a tick after the click.
async function openFilters() {
  fireEvent.click(screen.getByRole('button', { name: /^Filters/, expanded: false }));
  await screen.findByRole('group', { name: 'Period' });
}

describe('Transactions filters', () => {
  it('folds the filters away by default, and shows what is on as removable chips', async () => {
    route(routes());
    const { unmount } = wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    // Folded: search is there, the chip rows aren't.
    expect(screen.getByLabelText('Search merchant')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Period' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-filters')).not.toBeInTheDocument();
    // Manage banks stays reachable while folded.
    expect(screen.getByRole('button', { name: '🏦 Manage banks' })).toBeInTheDocument();

    await openFilters();
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Bank' })).getByRole('button', { name: /IOB/ }));
    await waitFor(() => expect(lastList().get('bankId')).toBe('b1'));
    expect(screen.getByRole('button', { name: 'Filters, 2 on' })).toBeInTheDocument();

    // Done folds it; the summary shows each filter with a ✕.
    fireEvent.click(screen.getByRole('button', { name: 'Done ▴' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Period' })).not.toBeInTheDocument());
    const active = screen.getByTestId('active-filters');
    expect(active).toHaveTextContent('This month');
    expect(active).toHaveTextContent('🏦 IOB');

    fireEvent.click(within(active).getByRole('button', { name: 'Remove filter 🏦 IOB' }));
    await waitFor(() => expect(lastList().get('bankId')).toBeNull());
    expect(screen.getByRole('button', { name: 'Filters, 1 on' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('active-filters')).getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(lastList().get('dateFrom')).toBeNull());
    expect(screen.queryByTestId('active-filters')).not.toBeInTheDocument();

    // Open/closed is remembered in this browser.
    await openFilters();
    expect(localStorage.getItem('velora-tx-filters-open')).toBe('1');
    unmount();
    wrap(<TransactionList />);
    expect(await screen.findByRole('group', { name: 'Period' })).toBeInTheDocument();
  });

  it('builds the query from source, bank, period and sort chips', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    let q = lastList();
    expect(q.get('sortBy')).toBe('date');
    expect(q.get('sortOrder')).toBe('desc');
    expect(q.get('totals')).toBe('1');
    expect(q.get('source')).toBeNull();

    await openFilters();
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

  it('📅 Pick date: one day, a From–To range, Today/Yesterday, and a removable chip', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    await openFilters();
    fireEvent.click(screen.getByRole('button', { name: '📅 Pick date' }));

    // Starts on today, as one whole local day.
    const now = new Date();
    await waitFor(() => expect(lastList().get('dateFrom')).toBe(new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()));
    expect(lastList().get('dateTo')).toBe(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString());

    // A particular day.
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-05' } });
    await waitFor(() => expect(lastList().get('dateFrom')).toBe(new Date(2026, 11, 5).toISOString()));
    expect(lastList().get('dateTo')).toBe(new Date(2026, 11, 5, 23, 59, 59, 999).toISOString());

    // Add an end day → a range; the first box becomes "From".
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-09' } });
    await waitFor(() => expect(lastList().get('dateTo')).toBe(new Date(2026, 11, 9, 23, 59, 59, 999).toISOString()));
    expect(lastList().get('dateFrom')).toBe(new Date(2026, 11, 5).toISOString());
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-05');

    // Folded, the chip names the days and ✕ clears them.
    fireEvent.click(screen.getByRole('button', { name: 'Done ▴' }));
    const active = await screen.findByTestId('active-filters');
    expect(active).toHaveTextContent('📅 5 Dec – 9 Dec 2026');
    fireEvent.click(within(active).getByRole('button', { name: /Remove filter 📅/ }));
    await waitFor(() => expect(lastList().get('dateFrom')).toBeNull());

    // Yesterday shortcut.
    await openFilters();
    fireEvent.click(screen.getByRole('button', { name: '📅 Pick date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    await waitFor(() => expect(lastList().get('dateFrom')).toBe(y.toISOString()));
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

    await openFilters();
    fireEvent.click(screen.getByRole('button', { name: '📉 Smallest' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Today' })).not.toBeInTheDocument());
    expect(await screen.findAllByTestId('tx-row')).toHaveLength(3);
  });

  it('shows a source-specific empty hint', async () => {
    route(routes({ '/transactions?': page([], {}) }));
    wrap(<TransactionList />);
    expect(await screen.findByText('No transactions found.')).toBeInTheDocument();
    await openFilters();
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
    await openFilters();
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

  it('the detail page deletes with Undo too: back to the list at once, server delete after the window', async () => {
    jest.useFakeTimers();
    route({
      'DELETE /transactions/': { message: 'ok' },
      '/transactions/categories': CATS,
      '/transactions/t3': { ...TXS[2], bankId: 'b1', upiId: null },
      '/banks': BANKS,
    });
    wrap(<TransactionDetail id="t3" />);
    await screen.findByText('Shop');
    expect(await screen.findByText('IOB', { selector: 'p' })).toBeInTheDocument(); // bank shown in the summary
    expect(screen.getByRole('link', { name: /Transactions/ })).toHaveAttribute('href', '/transactions');
    fireEvent.click(screen.getByRole('button', { name: '🗑️ Delete transaction' }));
    expect(mockPush).toHaveBeenCalledWith('/transactions');
    expect(await screen.findByText(/may bring it back/)).toBeInTheDocument();
    expect(callsTo('DELETE', '/transactions/t3')).toHaveLength(0);
    await act(async () => { jest.advanceTimersByTime(6000); });
    await waitFor(() => expect(callsTo('DELETE', '/transactions/t3')).toHaveLength(1));
  });

  it('Undo on the detail page delete sends nothing; Back remembers the list filters', async () => {
    jest.useFakeTimers();
    sessionStorage.setItem('velora-tx-list-qs', 'type=DEBIT&period=month');
    route({
      'DELETE /transactions/': { message: 'ok' },
      '/transactions/categories': CATS,
      '/transactions/t3': { ...TXS[2], bankId: null, upiId: null },
      '/banks': BANKS,
    });
    wrap(<TransactionDetail id="t3" />);
    await screen.findByText('Shop');
    expect(screen.getByRole('link', { name: /Transactions/ })).toHaveAttribute('href', '/transactions?type=DEBIT&period=month');
    fireEvent.click(screen.getByRole('button', { name: '🗑️ Delete transaction' }));
    expect(mockPush).toHaveBeenCalledWith('/transactions?type=DEBIT&period=month');
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await act(async () => { jest.advanceTimersByTime(7000); });
    expect(callsTo('DELETE', '/transactions/t3')).toHaveLength(0);
    sessionStorage.clear();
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
    // The form is open straight away: no Edit click.
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    fireEvent.click(within(await screen.findByRole('group', { name: 'Bank' })).getByRole('button', { name: /TMB/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(callsTo('PATCH', '/transactions/t3')).toHaveLength(1));
    expect(JSON.parse(callsTo('PATCH', '/transactions/t3')[0][2]!.body as string).bankId).toBe('b2');
  });
});

describe('Inline edit on the list', () => {
  it('clicking a row opens its edit form right there, and Save updates it without leaving the page', async () => {
    route(routes({
      'PATCH /transactions/': (init?: RequestInit) => ({ ...TXS[0], ...JSON.parse(init!.body as string) }),
      '/transactions/t1': { ...TXS[0], bankId: 'b1', upiId: null },
    }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    const rowBtn = screen.getByRole('button', { name: 'Edit Swiggy' });
    expect(rowBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(rowBtn);
    expect(rowBtn).toHaveAttribute('aria-expanded', 'true');

    const form = await screen.findByRole('form', { name: 'Edit Swiggy' });
    const merchant = within(form).getByLabelText('Merchant');
    expect(merchant).toHaveValue('Swiggy');
    expect(within(form).getByRole('link', { name: 'Open full page ↗' })).toHaveAttribute('href', '/transactions/t1');
    fireEvent.change(merchant, { target: { value: 'Swiggy Instamart' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(callsTo('PATCH', '/transactions/t1')).toHaveLength(1));
    const body = JSON.parse(callsTo('PATCH', '/transactions/t1')[0][2]!.body as string);
    expect(body.merchant).toBe('Swiggy Instamart');
    expect(body).not.toHaveProperty('date'); // date untouched → not sent, so it can't shift
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit Swiggy' })).not.toBeInTheDocument());
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('only one row is open at a time, and Cancel or Escape closes it', async () => {
    route(routes({
      '/transactions/t1': { ...TXS[0], bankId: 'b1', upiId: null },
      '/transactions/t2': { ...TXS[1], bankId: null, upiId: null },
    }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Swiggy' }));
    await screen.findByRole('form', { name: 'Edit Swiggy' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Salary' }));
    const salary = await screen.findByRole('form', { name: 'Edit Salary' });
    expect(screen.queryByRole('form', { name: 'Edit Swiggy' })).not.toBeInTheDocument();
    fireEvent.click(within(salary).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form', { name: 'Edit Salary' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Salary' }));
    const again = await screen.findByRole('form', { name: 'Edit Salary' });
    fireEvent.keyDown(within(again).getByLabelText('Merchant'), { key: 'Escape' });
    expect(screen.queryByRole('form', { name: 'Edit Salary' })).not.toBeInTheDocument();
  });

  it('shows the local day (not the UTC day) for an early-morning transaction', async () => {
    // 00:30 IST on 5 Jan = 19:00 UTC on 4 Jan (tests run in Asia/Kolkata).
    route(routes({ '/transactions/t1': { ...TXS[0], date: '2027-01-04T19:00:00.000Z', bankId: null, upiId: null } }));
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Swiggy' }));
    const form = await screen.findByRole('form', { name: 'Edit Swiggy' });
    expect(within(form).getByLabelText('Date')).toHaveValue('2027-01-05');
  });
});

describe('Banks', () => {
  it('bank chips show colour, name, last date and count', async () => {
    route(routes());
    wrap(<TransactionList />);
    await openFilters();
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
    await openFilters();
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

describe('Filters in the URL', () => {
  it('reads filters from the page params (the Dashboard links here) and shows them as chips', async () => {
    route(routes());
    const params = { type: 'DEBIT', categoryId: 'food', period: 'month', sort: 'biggest', q: 'swi' };
    window.history.replaceState(null, '', `/transactions?${new URLSearchParams(params)}`);
    wrap(<TransactionList initialSearch={params} />);
    await waitFor(() => expect(lastList()?.get('type')).toBe('DEBIT'));
    const q = lastList();
    expect(q.get('categoryId')).toBe('food');
    expect(q.get('sortBy')).toBe('amount');
    expect(q.get('search')).toBe('swi');
    expect(q.get('dateFrom')).toBeTruthy();
    expect(screen.getByLabelText('Search merchant')).toHaveValue('swi');
    const chips = await screen.findByTestId('active-filters');
    expect(within(chips).getByRole('button', { name: /Remove filter 💸 Expenses/ })).toBeInTheDocument();
    expect(within(chips).getByRole('button', { name: /Remove filter This month/ })).toBeInTheDocument();
  });

  it('a from date alone means that day (custom period); junk values are ignored', async () => {
    route(routes());
    const params = { from: '2026-12-01', to: '2026-12-31', type: 'nope', sort: 'weird' };
    window.history.replaceState(null, '', `/transactions?${new URLSearchParams(params)}`);
    wrap(<TransactionList initialSearch={params} />);
    await waitFor(() => expect(lastList()?.get('dateFrom')).toBeTruthy());
    expect(lastList().get('type')).toBeNull();
    expect(lastList().get('sortBy')).toBe('date');
    expect(window.location.search).toBe('?period=custom&from=2026-12-01&to=2026-12-31');
  });

  it('writes filter changes to the URL without adding history entries; defaults are left out', async () => {
    route(routes());
    const before = window.history.length;
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    expect(window.location.search).toBe('');
    await openFilters();
    fireEvent.click(screen.getByRole('button', { name: 'Last month' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Type' })).getByRole('button', { name: '💰 Income' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Bank' })).getByRole('button', { name: 'No bank' }));
    await waitFor(() => expect(window.location.search).toBe('?type=CREDIT&bankId=none&period=last-month'));
    fireEvent.change(screen.getByLabelText('Search merchant'), { target: { value: 'Sal ary' } });
    await waitFor(() => expect(new URLSearchParams(window.location.search).get('q')).toBe('Sal ary'));
    expect(window.history.length).toBe(before);
    // Back from a transaction's full page goes to this same list.
    expect(sessionStorage.getItem('velora-tx-list-qs')).toContain('type=CREDIT');

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('re-reads the address bar on mount (Back restores the filters)', async () => {
    window.history.replaceState(null, '', '/transactions?source=SMS');
    route(routes());
    wrap(<TransactionList />);
    await waitFor(() => expect(lastList()?.get('source')).toBe('SMS'));
  });

  it('keeps ?add working alongside filters', async () => {
    window.history.replaceState(null, '', '/transactions?add=income&type=CREDIT');
    route(routes());
    wrap(<TransactionList initialAdd="CREDIT" initialSearch={{ add: 'income', type: 'CREDIT' }} />);
    expect(await screen.findByRole('dialog', { name: 'Add Transaction' })).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe('?type=CREDIT'));
  });
});

describe('Keyboard shortcuts', () => {
  it('"/" focuses search and "n" opens Add — but not while typing or with modifiers', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    const search = screen.getByLabelText('Search merchant');

    fireEvent.keyDown(document.body, { key: 'n', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Add Transaction' })).not.toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: '/' });
    expect(search).toHaveFocus();

    // Typing "n" in the search box types, it doesn't open Add.
    fireEvent.keyDown(search, { key: 'n' });
    expect(screen.queryByRole('dialog', { name: 'Add Transaction' })).not.toBeInTheDocument();

    search.blur();
    fireEvent.keyDown(document.body, { key: 'n' });
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' });
    // With a dialog open, "/" belongs to the dialog.
    fireEvent.keyDown(document.body, { key: '/' });
    expect(search).not.toHaveFocus();
    expect(within(dialog).getByLabelText('Amount (₹)')).toHaveFocus();
  });
});

describe('Add form', () => {
  it('a stray backdrop click or Esc asks before wiping what was typed', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: /Add Transaction/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Transaction' });
    const amount = within(dialog).getByLabelText('Amount (₹)');
    expect(amount).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(amount, { target: { value: '120' } });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByRole('alertdialog', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(within(dialog).getByLabelText('Amount (₹)')).toHaveValue(120);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add Transaction' })).not.toBeInTheDocument());
  });

  it('closes straight away when nothing was typed', async () => {
    route(routes());
    wrap(<TransactionList />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: /Add Transaction/ }));
    await screen.findByRole('dialog', { name: 'Add Transaction' });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add Transaction' })).not.toBeInTheDocument());
  });
});
