/**
 * Budgets page: keyboard-friendly month stepper, category chips (no custom
 * dropdown), labelled amount field, and an error state with Try again.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import BudgetManager from '@/app/budgets/BudgetManager';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));
const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;

const CATS = [{ id: 'c1', name: 'Food', icon: '🍔' }, { id: 'c2', name: 'Fuel', icon: '⛽' }];

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

beforeEach(() => {
  mockApi.mockReset();
  jest.useFakeTimers({ now: new Date(2027, 0, 15, 10), doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'nextTick', 'setImmediate', 'clearImmediate'] });
});
afterEach(() => { jest.useRealTimers(); });

function routes(budgets: () => unknown = () => ({ data: [], month: 1, year: 2027 })) {
  mockApi.mockImplementation(async (path: string, _t: string, init?: RequestInit) => {
    if (path === '/transactions/categories') return CATS as never;
    if (path.startsWith('/budgets') && (init?.method ?? 'GET') === 'GET') return budgets() as never;
    if (path === '/budgets' && init?.method === 'PUT') return {} as never;
    throw new Error(`unmocked ${path}`);
  });
}
const budgetGets = () => mockApi.mock.calls.filter(([p, , i]) => p.startsWith('/budgets?') && !i?.method).map(([p]) => p);

it('steps months with ‹ › (rolling the year) and jumps back to This month', async () => {
  routes();
  wrap(<BudgetManager />);
  expect(screen.getByTestId('budget-month')).toHaveTextContent('January 2027');
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  expect(screen.getByTestId('budget-month')).toHaveTextContent('December 2026');
  await waitFor(() => expect(budgetGets()).toContain('/budgets?month=12&year=2026'));
  fireEvent.click(screen.getByRole('button', { name: 'This month' }));
  expect(screen.getByTestId('budget-month')).toHaveTextContent('January 2027');
  expect(screen.queryByRole('button', { name: 'This month' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(screen.getByTestId('budget-month')).toHaveTextContent('February 2027');
});

it('adds a budget by picking a category chip and typing a labelled amount', async () => {
  routes();
  wrap(<BudgetManager />);
  const addBtn = await screen.findByRole('button', { name: /Set a budget for another category/ });
  await waitFor(() => expect(addBtn).toBeEnabled()); // once categories are in
  fireEvent.click(addBtn);
  const group = await screen.findByRole('group', { name: 'Category' });
  fireEvent.click(await within(group).findByRole('button', { name: '⛽ Fuel' }));
  const amount = screen.getByLabelText('Monthly limit (₹)');
  expect(amount).toHaveAttribute('inputmode', 'decimal');
  fireEvent.change(amount, { target: { value: '3000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Budget' }));
  await waitFor(() => expect(mockApi.mock.calls.some(([p, , i]) => p === '/budgets' && i?.method === 'PUT')).toBe(true));
  const put = mockApi.mock.calls.find(([p, , i]) => p === '/budgets' && i?.method === 'PUT')!;
  expect(JSON.parse(put[2]!.body as string)).toEqual({ categoryId: 'c2', amount: 3000, month: 1, year: 2027 });
});

it('shows Couldn’t load + Try again instead of "No budgets" on an error', async () => {
  let fail = true;
  routes(() => { if (fail) throw new Error('down'); return { data: [], month: 1, year: 2027 }; });
  wrap(<BudgetManager />);
  expect(await screen.findByText(/Couldn’t load your budgets/)).toBeInTheDocument();
  expect(screen.queryByText(/No budgets set/)).not.toBeInTheDocument();
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/No budgets set for January 2027/)).toBeInTheDocument();
});
