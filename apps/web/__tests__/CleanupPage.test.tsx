/**
 * Tests for the web "Fix names & categories" page (/cleanup), the port of the
 * phone's cleanup screen. Clerk and apiFetch are mocked; routes match by
 * prefix, so specific paths come first.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import CleanupView from '@/app/cleanup/CleanupView';
import type { CleanupGroup } from '@income/core/cleanup';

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

let qc: QueryClient;
function wrap(ui: ReactNode) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

const callsTo = (method: string, path: string) =>
  mockApi.mock.calls.filter(([p, , init]) => (init?.method ?? 'GET') === method && p === path);
const bodyOf = (method: string, path: string, i = 0) => JSON.parse(callsTo(method, path)[i][2]!.body as string);

const CATS = [
  { id: 'food', name: 'Food', icon: '🍔' },
  { id: 'shop', name: 'Shopping', icon: '🛍️' },
  { id: 'other', name: 'Other', icon: '📦' },
];

const swiggy: CleanupGroup = {
  merchant: 'Swiggy', count: 5, total: 1500, lastDate: '2026-12-20T10:00:00Z', kind: 'ok',
  issues: ['mixed-category'],
  categories: [{ id: 'shop', name: 'Shopping', icon: '🛍️', count: 3 }, { id: 'food', name: 'Food', icon: '🍔', count: 2 }],
  suggestedCategoryId: 'food', upiIds: [],
};
const rawId: CleanupGroup = {
  merchant: 'q123456789@ybl', count: 2, total: 400, lastDate: '2026-12-18T10:00:00Z', kind: 'raw-id',
  issues: ['raw-name', 'no-category'],
  categories: [{ id: null, name: null, icon: null, count: 2 }],
  suggestedCategoryId: null, upiIds: ['q123456789@ybl'],
};
const upiPayment: CleanupGroup = {
  merchant: 'UPI Payment', count: 3, total: 900, lastDate: '2026-12-21T10:00:00Z', kind: 'generic',
  issues: ['no-category'],
  categories: [{ id: null, name: null, icon: null, count: 3 }],
  suggestedCategoryId: null, upiIds: ['milk@okaxis'],
  rows: [
    { id: 'r1', amount: 300, date: '2026-12-21T10:00:00Z', type: 'DEBIT', description: null, upiId: 'milk@okaxis', categoryId: null, bank: { name: 'IOB', color: '#6366f1' } },
    { id: 'r2', amount: 250, date: '2026-12-19T10:00:00Z', type: 'DEBIT', description: 'tea', upiId: null, categoryId: null, bank: null },
    { id: 'r3', amount: 350, date: '2026-12-15T10:00:00Z', type: 'DEBIT', description: null, upiId: null, categoryId: null, bank: null },
  ],
};
const zomato: CleanupGroup = {
  merchant: 'Zomato', count: 4, total: 1200, lastDate: '2026-12-10T10:00:00Z', kind: 'ok',
  issues: [], categories: [{ id: 'food', name: 'Food', icon: '🍔', count: 4 }],
  suggestedCategoryId: null, upiIds: [],
};
const GROUPS = [swiggy, rawId, upiPayment, zomato];
const UNDO = { rows: [{ id: 't1', merchant: 'Swiggy', categoryId: 'shop', newMerchant: 'Swiggy', newCategoryId: 'food' }], payees: [] };

function routes(extra: Routes = {}): Routes {
  return {
    ...extra,
    '/transactions/cleanup': { groups: GROUPS, needsAttention: 3, entries: 10 },
    '/transactions/categories': CATS,
    'POST /transactions/cleanup/fix': { updated: 5, skipped: 0, remembered: 1, undo: UNDO },
    'POST /transactions/cleanup/undo': { restored: 1, skipped: 0 },
  };
}

const names = () => screen.queryAllByTestId('cleanup-group').map(el => within(el).getAllByRole('button')[0].getAttribute('aria-label')!.split(',')[0]);

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
});

describe('Cleanup page', () => {
  it('shows Needs attention with a count, and All names lists every group', async () => {
    route(routes());
    wrap(<CleanupView />);
    expect(await screen.findByRole('tab', { name: 'Needs attention · 3' })).toBeInTheDocument();
    expect(screen.getByText('3 names need a look (10 entries)')).toBeInTheDocument();
    expect(names()).toEqual(['Swiggy', 'q123456789@ybl', 'UPI Payment']);
    expect(screen.getByText('🔀 Different categories')).toBeInTheDocument();
    expect(screen.getByText('🆔 Not a real name')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'All names' }));
    expect(names()).toEqual(['Swiggy', 'q123456789@ybl', 'UPI Payment', 'Zomato']);

    fireEvent.change(screen.getByLabelText('Search names'), { target: { value: 'milk@' } });
    expect(names()).toEqual(['UPI Payment']); // matched by UPI ID
  });

  it('"Looks fine" hides a name, saves it in this browser, and stays hidden on reload', async () => {
    route(routes());
    const { unmount } = wrap(<CleanupView />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: 'Swiggy looks fine, hide it' }));
    expect(names()).toEqual(['q123456789@ybl', 'UPI Payment']);
    expect(screen.getByRole('tab', { name: 'Needs attention · 2' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('velora-cleanup-ok')!)).toEqual({ Swiggy: 'mixed-category' });
    expect(await screen.findByText('“Swiggy” hidden from Needs attention')).toBeInTheDocument();

    unmount();
    wrap(<CleanupView />);
    expect(await screen.findByRole('tab', { name: 'Needs attention · 2' })).toBeInTheDocument();
    expect(names()).not.toContain('Swiggy');

    // In All names it says so, and can be put back.
    fireEvent.click(screen.getByRole('tab', { name: 'All names' }));
    expect(screen.getByText('✓ You marked this as fine')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show in Needs attention' }));
    expect(JSON.parse(localStorage.getItem('velora-cleanup-ok')!)).toEqual({});
  });

  it('one-tap suggestion posts the suggested category and remembers it', async () => {
    route(routes());
    wrap(<CleanupView />);
    expect(await screen.findByText('✨ Looks like 🍔 Food')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'File Swiggy under Food' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/cleanup/fix')).toHaveLength(1));
    expect(bodyOf('POST', '/transactions/cleanup/fix')).toEqual({ merchant: 'Swiggy', categoryId: 'food', remember: true });
    expect(await screen.findByText('Fixed 5 entries')).toBeInTheDocument();
  });

  it('fix modal: empty name for a UPI ID, merge chip fills an existing name, posts rename', async () => {
    route(routes());
    wrap(<CleanupView />);
    await screen.findByText('q123456789@ybl');
    fireEvent.click(screen.getByRole('button', { name: /^q123456789@ybl, 2 entries/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Fix “q123456789@ybl”' });
    const input = within(dialog).getByLabelText('Name') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(within(dialog).getByRole('button', { name: 'Type a name or pick a category' })).toBeDisabled();
    expect(within(dialog).getByText('Use this for future bank SMS from q123456789@ybl')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'swig' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Swiggy · 5' }));
    expect(input.value).toBe('Swiggy');
    fireEvent.click(within(dialog).getByRole('button', { name: '🛍️ Shopping' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fix 2 entries' }));

    await waitFor(() => expect(callsTo('POST', '/transactions/cleanup/fix')).toHaveLength(1));
    expect(bodyOf('POST', '/transactions/cleanup/fix')).toEqual({
      merchant: 'q123456789@ybl', newName: 'Swiggy', categoryId: 'shop', remember: true,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('suggested category comes first after "Keep as is", marked ✨', async () => {
    route(routes());
    wrap(<CleanupView />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: /^Swiggy, 5 entries/ }));
    const dialog = await screen.findByRole('dialog');
    const chips = within(within(dialog).getByRole('group', { name: 'Category' })).getAllByRole('button').map(b => b.textContent);
    expect(chips.slice(0, 3)).toEqual(['Keep as is', '✨ 🍔 Food', '🛍️ Shopping']);
    expect((within(dialog).getByLabelText('Name') as HTMLInputElement).value).toBe('Swiggy');
  });

  it('shared label: only the ticked entries are fixed', async () => {
    route(routes());
    wrap(<CleanupView />);
    await screen.findByText('UPI Payment');
    fireEvent.click(screen.getByRole('button', { name: /^UPI Payment, 3 entries/ }));
    expect(screen.getByRole('button', { name: 'Tick the entries that are the same payee' })).toBeDisabled();
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[2]);
    fireEvent.click(screen.getByRole('button', { name: 'Fix 2 selected' }));

    const dialog = await screen.findByRole('dialog', { name: 'Fix “UPI Payment”' });
    expect(within(dialog).getByText('2 entries will change')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Milk man' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fix 2 entries' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/cleanup/fix')).toHaveLength(1));
    expect(bodyOf('POST', '/transactions/cleanup/fix')).toEqual({
      merchant: 'UPI Payment', newName: 'Milk man', remember: true, ids: ['r1', 'r3'],
    });
  });

  it('Undo posts the undo payload and says it is back as it was', async () => {
    route(routes());
    wrap(<CleanupView />);
    await screen.findByText('Swiggy');
    fireEvent.click(screen.getByRole('button', { name: 'File Swiggy under Food' }));
    await screen.findByText('Fixed 5 entries');
    const spy = jest.spyOn(qc, 'invalidateQueries');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/cleanup/undo')).toHaveLength(1));
    expect(bodyOf('POST', '/transactions/cleanup/undo')).toEqual(UNDO);
    expect(await screen.findByText('Undone — back as it was')).toBeInTheDocument();
    const keys = spy.mock.calls.map(([f]) => (f?.queryKey as unknown[] | undefined)?.[0]);
    expect(keys).toEqual(expect.arrayContaining(['transactions', 'dashboard', 'tx-cleanup']));
    spy.mockRestore();
  });

  it('remember checkbox: by name for a real name, hidden for picked entries with no UPI ID', async () => {
    route(routes());
    wrap(<CleanupView />);
    await screen.findByText('Swiggy');

    // Real name, no UPI IDs → remembered by the name.
    fireEvent.click(screen.getByRole('button', { name: /^Swiggy, 5 entries/ }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Use this for future bank SMS named “Swiggy”')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: '🛍️ Shopping' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fix 5 entries' }));
    await waitFor(() => expect(callsTo('POST', '/transactions/cleanup/fix')).toHaveLength(1));
    expect(bodyOf('POST', '/transactions/cleanup/fix')).toEqual({ merchant: 'Swiggy', categoryId: 'shop' }); // unticked
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Shared label, picked entries without a UPI ID → nothing to remember by.
    fireEvent.click(screen.getByRole('button', { name: /^UPI Payment, 3 entries/ }));
    fireEvent.click(screen.getAllByRole('checkbox')[1]); // r2: no UPI ID
    fireEvent.click(screen.getByRole('button', { name: 'Fix 1 selected' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/future bank SMS/)).not.toBeInTheDocument();
  });
});
