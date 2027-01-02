/**
 * Dashboard cards: each shows "Couldn't load — Try again" on an error (not an
 * empty state), and the numbers link into Transactions via its URL filters.
 */
import '@testing-library/jest-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { useDashboard } from '@/lib/useDashboard';
import CategoryChart from '@/app/dashboard/CategoryChart';
import MonthlyChart from '@/app/dashboard/MonthlyChart';
import BudgetProgress from '@/app/dashboard/BudgetProgress';
import { monthRangeHref } from '@/app/dashboard/cardError';

jest.mock('@/lib/useDashboard', () => ({ useDashboard: jest.fn() }));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
// The charts themselves are lazy recharts bundles; a stand-in keeps this about the cards.
jest.mock('next/dynamic', () => () => function ChartStub() { return <div data-testid="chart" />; });

const mockDash = useDashboard as jest.MockedFunction<typeof useDashboard>;
const refetch = jest.fn();
const state = (over: object) => mockDash.mockReturnValue({ isLoading: false, error: null, data: undefined, refetch, ...over } as never);

beforeEach(() => { refetch.mockReset(); mockPush.mockReset(); });

describe.each([
  ['CategoryChart', CategoryChart],
  ['MonthlyChart', MonthlyChart],
  ['BudgetProgress', BudgetProgress],
])('%s error state', (_name, Card) => {
  it('shows Try again, which refetches', () => {
    state({ error: new Error('down') });
    render(<Card />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn’t load/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });
});

describe('links into Transactions', () => {
  it('category legend rows open that category this month', () => {
    state({ data: { categories: [
      { category: { id: 'food', name: 'Food', icon: '🍔' }, total: 300 },
      { category: { name: 'Other', icon: '📦' }, total: 100 },
    ] } });
    render(<CategoryChart />);
    expect(screen.getByRole('link', { name: /Food: 75%/ })).toHaveAttribute('href', '/transactions?type=DEBIT&categoryId=food&period=month');
    // The "Other" bucket has no id, so it isn't a link.
    expect(screen.queryByRole('link', { name: /Other/ })).not.toBeInTheDocument();
  });

  it('month links open that whole month', () => {
    state({ data: { monthly: [{ month: 'Feb', year: 2024, income: 1, expenses: 2 }] } });
    render(<MonthlyChart />);
    const nav = screen.getByRole('navigation', { name: 'Transactions by month' });
    expect(within(nav).getByRole('link', { name: 'Feb 2024 transactions' }))
      .toHaveAttribute('href', '/transactions?period=custom&from=2024-02-01&to=2024-02-29');
    expect(monthRangeHref(2026, 11, 'DEBIT')).toBe('/transactions?type=DEBIT&period=custom&from=2026-12-01&to=2026-12-31');
  });

  it('budget rows open that category’s spending', () => {
    state({ data: { budgets: { month: 1, year: 2027, data: [
      { id: 'b', amount: 1000, month: 1, year: 2027, category: { id: 'food', name: 'Food', icon: '🍔' }, spent: 1200, remaining: -200, percentUsed: 120 },
    ] } } });
    render(<BudgetProgress />);
    expect(screen.getByRole('link', { name: '🍔 Food' })).toHaveAttribute('href', '/transactions?type=DEBIT&categoryId=food&period=month');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });
});
