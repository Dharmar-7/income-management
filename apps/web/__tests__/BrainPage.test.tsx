/**
 * Tests for the web Velora Brain page (/brain), ported from the phone's Brain
 * tab: Ask, Insights, Planners and Tax. Real React Query; Clerk and apiFetch
 * are mocked and routed by URL. The maths comes from @income/core, so the
 * expected numbers are worked out with the same functions.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import BrainView from '@/app/brain/BrainView';
import { inr } from '@income/core/brain/core';
import { sipNeeded } from '@income/core/brain/planners';
import { compareRegimes, verdictLine, EMPTY_TAX_INPUT } from '@income/core/brain/tax';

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
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

// ─── Sample data ────────────────────────────────────────────────────────────

const now = new Date();
// A moment inside the month `offset` months ago (day 5 for past months; the
// very start of this month, so it's never in the future).
const at = (offset: number, day = 5) =>
  (offset === 0 ? new Date(now.getFullYear(), now.getMonth(), 1, 0, 30) : new Date(now.getFullYear(), now.getMonth() - offset, day, 12)).toISOString();

const categories = [
  { id: 'food', name: 'Food & Dining', icon: '🍔' },
  { id: 'rent', name: 'Rent', icon: '🏠' },
  { id: 'subs', name: 'Subscriptions', icon: '📺' },
];

let n = 0;
const tx = (merchant: string, amount: number, date: string, type: 'DEBIT' | 'CREDIT' = 'DEBIT', categoryId: string | null = null) =>
  ({ id: `t${++n}`, merchant, amount, date, type, categoryId });

const transactions = [
  tx('Swiggy', 500, at(0), 'DEBIT', 'food'),
  ...[1, 2, 3].flatMap(m => [
    tx('Salary', 100000, at(m, 1), 'CREDIT'),
    tx('House rent', 20000, at(m, 3), 'DEBIT', 'rent'),
    // Day 20, not earlier: the last charge must be under 45 days old on ANY day the test runs.
    tx('Netflix', 649, at(m, 20), 'DEBIT', 'subs'),
    tx('Swiggy', 3000, at(m, 15), 'DEBIT', 'food'),
  ]),
];

function routes(extra: Routes = {}): Routes {
  return {
    '/transactions/history': { from: at(11), months: 12, truncated: false, transactions },
    '/transactions/categories': categories,
    '/dashboard/overview': { budgets: { data: [] }, networth: { netWorth: 250000 } },
    '/loans': [],
    '/goals': [],
    '/cash/balance': { balance: 60000, totalIn: 300000, totalOut: 240000 },
    '/savings': [],
    '/recurring': [],
    '/reports/category-averages': { months: 3, perCategory: [], totalAvgMonthly: 23649, uncategorizedAvgMonthly: 0 },
    ...extra,
  };
}

beforeAll(() => {
  window.scrollTo = jest.fn(); // jsdom doesn't implement scrolling
});

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
});

// ─── Ask ────────────────────────────────────────────────────────────────────

describe('Velora Brain: Ask', () => {
  it('answers a typed question from the sample transactions', async () => {
    route(routes());
    wrap(<BrainView />);
    const input = await screen.findByLabelText('Ask about your money');
    fireEvent.change(input, { target: { value: 'How much did I spend on food last month?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText(/You spent ₹3,000 on .*Food & Dining/)).toBeInTheDocument();
    expect(screen.getByText('How much did I spend on food last month?')).toBeInTheDocument();
    expect(screen.getByText('1 transaction.')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('answers a sample question chip and can clear the conversation', async () => {
    route(routes());
    wrap(<BrainView />);
    fireEvent.click(await screen.findByRole('button', { name: 'How much did I spend this month?' }));
    expect(await screen.findByText('You spent ₹500 this month')).toBeInTheDocument();
    expect(screen.queryByText('Try asking')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Clear conversation'));
    expect(screen.getByText('Try asking')).toBeInTheDocument();
  });

  it('suggests questions when it doesn’t understand, and opens another tab from an answer', async () => {
    route(routes());
    wrap(<BrainView />);
    fireEvent.change(await screen.findByLabelText('Ask about your money'), { target: { value: 'tell me a joke' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText("I didn't catch that")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Ask about your money'), { target: { value: 'old or new tax regime?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    fireEvent.click(await screen.findByText('Open the Tax tab →'));
    expect(screen.getByRole('tab', { name: '🧾 Tax' })).toHaveAttribute('aria-selected', 'true');
  });
});

// ─── Insights ───────────────────────────────────────────────────────────────

describe('Velora Brain: Insights', () => {
  it('shows this month, the 6-month trend, savings rate and repeating charges', async () => {
    route(routes());
    wrap(<BrainView initialTab="insights" />);
    expect(await screen.findByText('📊 Last 6 months')).toBeInTheDocument();
    expect(screen.getByText('spent so far this month')).toBeInTheDocument();
    expect(screen.getAllByText('₹500').length).toBeGreaterThan(0);
    expect(screen.getByText(/💰 Savings rate,/)).toBeInTheDocument();
    // Spent 20,000 + 649 + 3,000 of 1,00,000 → 76% kept.
    expect(screen.getByText('76%')).toBeInTheDocument();
    expect(screen.getByText('🔁 Repeating monthly charges')).toBeInTheDocument();
    expect(screen.getByText('Netflix')).toBeInTheDocument();
  });

  it('points to Import when there are no transactions', async () => {
    route(routes({ '/transactions/history': { from: at(11), months: 12, truncated: false, transactions: [] } }));
    wrap(<BrainView initialTab="insights" />);
    expect(await screen.findByText(/No transactions yet/)).toBeInTheDocument();
    expect(screen.getByText('Import a statement').closest('a')).toHaveAttribute('href', '/import');
  });
});

// ─── Planners ───────────────────────────────────────────────────────────────

describe('Velora Brain: Planners', () => {
  it('works out the monthly amount for a goal', async () => {
    route(routes());
    wrap(<BrainView initialTab="planners" />);
    fireEvent.click(await screen.findByText('🎯 Goal planner'));
    fireEvent.change(screen.getByLabelText('Target amount (₹)'), { target: { value: '120000' } });
    fireEvent.change(screen.getByLabelText('Months to go'), { target: { value: '12' } });
    // 12 months → the conservative default is 7%.
    expect(screen.getByText('Using 7%, a conservative figure for a 12-month horizon. Click to change.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '8%' }));

    const plan = sipNeeded(120000, 0, 12, 8);
    expect(screen.getByText(inr(plan.monthly))).toBeInTheDocument();
    expect(screen.getByText(`invested every month at 8% a year reaches ${inr(120000)} in 12 months.`)).toBeInTheDocument();
    expect(screen.getByText(/Returns aren't guaranteed/)).toBeInTheDocument();
  });

  it('gives an affordability verdict', async () => {
    route(routes());
    wrap(<BrainView initialTab="planners" />);
    fireEvent.change(await screen.findByLabelText('Price (₹)'), { target: { value: '5000' } });
    expect(screen.getByText(/^(✅|🟡|🟠|🔴) /)).toBeInTheDocument();
  });

  it('compares loan payoff plans', async () => {
    route(routes({
      '/loans': [{ id: 'l1', name: 'Car loan', isActive: true, interestRate: 9, emiAmount: 10000, outstandingBalance: 200000, remainingEmis: 22, emiDay: 5 }],
    }));
    wrap(<BrainView initialTab="planners" />);
    fireEvent.click(await screen.findByText('🏦 Loan payoff'));
    expect(screen.getByText('EMIs only')).toBeInTheDocument();
    expect(screen.getByText(/Paying ₹2,000 extra saves/)).toBeInTheDocument();
  });
});

// ─── Tax ────────────────────────────────────────────────────────────────────

describe('Velora Brain: Tax', () => {
  it('compares old and new regimes and saves the better one', async () => {
    // Start from the old regime so the "Set … as my regime" button shows.
    localStorage.setItem('velora-money-profile', JSON.stringify({ regime: 'old' }));
    route(routes());
    wrap(<BrainView initialTab="tax" />);
    fireEvent.change(await screen.findByLabelText('Annual income (₹)'), { target: { value: '1500000' } });

    const cmp = compareRegimes({ ...EMPTY_TAX_INPUT, grossIncome: 1500000, salaried: true, age: null });
    expect(screen.getByText(new RegExp(verdictLine(cmp).replace(/[()]/g, '\\$&')))).toBeInTheDocument();
    expect(within(screen.getByTestId('regime-new')).getByText(inr(cmp.new.total))).toBeInTheDocument();
    expect(within(screen.getByTestId('regime-old')).getByText(inr(cmp.old.total))).toBeInTheDocument();
    expect(screen.getByText('How it\'s worked out')).toBeInTheDocument();

    expect(cmp.better).toBe('new');
    fireEvent.click(screen.getByText('Set New as my regime'));
    expect(await screen.findByText(/The Coach's calendar now follows it/)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('velora-money-profile') ?? '{}')).toMatchObject({ regime: 'new' });
    expect(screen.queryByText('Set New as my regime')).not.toBeInTheDocument();
  });

  it('offers to fill income from the average monthly income', async () => {
    route(routes());
    wrap(<BrainView initialTab="tax" />);
    fireEvent.click(await screen.findByText(/Use my average income × 12/));
    expect(screen.getByLabelText('Annual income (₹)')).toHaveValue('1200000');
  });
});
