/**
 * Tests for the web Investment Coach and Stock Check pages ported from mobile.
 * Real React Query; Clerk and apiFetch are mocked and routed by URL. The money
 * profile lives in localStorage ('velora-money-profile').
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import CoachView from '@/app/coach/CoachView';
import StockCheckView from '@/app/stock-check/StockCheckView';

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

const PROFILE_KEY = 'velora-money-profile';
const saving = (id: string, name: string, type: string, currentValue: number, sipAmount: number | null = null) =>
  ({ id, name, type, investedAmount: currentValue, currentValue, sipAmount });

// Savings/loans/goals answer; the Safety Net's extra endpoints (cash, recurring,
// averages) are left unmocked, so its fund is unknown.
function coachRoutes(extra: Routes = {}) {
  route({
    '/savings': [saving('s1', 'Bank FD', 'FIXED_DEPOSIT', 50000), saving('s2', 'Index fund', 'MUTUAL_FUNDS', 50000, 2000)],
    '/loans': [],
    '/goals': [],
    ...extra,
  });
}

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
});

// ─── Investment Coach ───────────────────────────────────────────────────────

describe('Investment Coach', () => {
  it('asks for a profile first and rejects an out-of-range age', async () => {
    coachRoutes();
    wrap(<CoachView />);
    expect(await screen.findByText('Stays in this browser. Used to personalise targets and the calendar.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Age'), { target: { value: '12' } });
    fireEvent.click(screen.getByText('Save profile'));
    expect(await screen.findByText('Enter an age between 18 and 80')).toBeInTheDocument();
    expect(localStorage.getItem(PROFILE_KEY)).toBeNull();
  });

  it('saves the profile to this browser and shows the summary', async () => {
    coachRoutes();
    wrap(<CoachView />);
    fireEvent.change(await screen.findByLabelText('Age'), { target: { value: '30' } });
    fireEvent.click(screen.getByText('High'));
    fireEvent.click(screen.getByText('Old'));
    fireEvent.click(screen.getByRole('switch', { name: 'I have health insurance' }));
    // Term cover only appears once someone depends on you.
    expect(screen.queryByRole('switch', { name: 'I have term life insurance' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Someone depends on my income' }));
    expect(screen.getByRole('switch', { name: 'I have term life insurance' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Save profile'));

    expect(await screen.findByText('Profile saved')).toBeInTheDocument();
    expect(await screen.findByText('Age 30 · High risk · Old tax regime')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(PROFILE_KEY)!)).toEqual({
      age: 30, risk: 'high', regime: 'old', hasHealthInsurance: true, hasDependents: true, hasTermInsurance: false,
    });
  });

  it('edits an existing profile and keeps the change', async () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 40, risk: 'medium', regime: 'new' }));
    coachRoutes();
    wrap(<CoachView />);
    expect(await screen.findByText('Age 40 · Medium risk · New tax regime')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Edit'));
    expect(screen.getByLabelText('Age')).toHaveValue('40');
    fireEvent.click(screen.getByText('Low'));
    fireEvent.click(screen.getByText('Save profile'));
    expect(await screen.findByText('Age 40 · Low risk · New tax regime')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(PROFILE_KEY)!)).toMatchObject({ age: 40, risk: 'low' });
  });

  it('judges the same investments against an age-based target', async () => {
    // 50% equity. Age 25 (medium risk) → 75% target: too little equity.
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 25, risk: 'medium', regime: 'new' }));
    coachRoutes();
    const { unmount } = wrap(<CoachView />);
    expect(await screen.findByText(/Equity is only 50% vs your 75% target/)).toBeInTheDocument();
    expect(screen.getByText('· target 75%')).toBeInTheDocument();
    unmount();

    // Age 55 → 45% target: within 10 points, nothing to do.
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 55, risk: 'medium', regime: 'new' }));
    wrap(<CoachView />);
    expect(await screen.findByText(/Your mix is within 10 points of your target/)).toBeInTheDocument();
    expect(screen.getAllByText('· target 45%')).toHaveLength(2); // equity 45 and debt 45
  });

  it('walks the readiness steps from the profile, loans and SIPs', async () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 30, risk: 'medium', regime: 'new', hasHealthInsurance: false }));
    coachRoutes({ '/loans': [{ id: 'l1', name: 'Credit card', interestRate: 36, isActive: true }] });
    wrap(<CoachView />);
    expect(await screen.findByText("You're on step 1 of 5: Emergency fund (6 months)")).toBeInTheDocument();
    expect(screen.getByText('Set your emergency fund in Safety Net so we can measure this.').closest('a'))
      .toHaveAttribute('href', '/safety-net');
    expect(screen.getByText('Clear high-interest debt').closest('a')).toHaveAttribute('href', '/loans');
    expect(screen.getByText(/A health policy \(beyond any employer cover\)/)).toBeInTheDocument();
    expect(screen.getByText('You invest ₹2,000/month through SIPs.')).toBeInTheDocument();
  });

  it('matches a goal to the right kind of investment and expands a Learn card', async () => {
    const inTwoYears = new Date(Date.now() + 24.5 * 30.4375 * 86400000).toISOString();
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 30 }));
    coachRoutes({ '/goals': [{ id: 'g1', name: 'Bike', icon: '🏍️', targetAmount: 150000, savedAmount: 30000, targetDate: inTwoYears }] });
    wrap(<CoachView />);
    expect(await screen.findByText('₹1,20,000 to go')).toBeInTheDocument();
    expect(screen.getByText(/1–3 years: FDs\/RDs or short-term debt funds/)).toBeInTheDocument();

    const learn = screen.getAllByRole('button', { expanded: false })[0];
    fireEvent.click(learn);
    await waitFor(() => expect(learn).toHaveAttribute('aria-expanded', 'true'));
  });

  it('points to Savings when there are no investments or goals', async () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ age: 30 }));
    route({ '/savings': [], '/loans': [], '/goals': [] });
    wrap(<CoachView />);
    expect((await screen.findByText('Open Savings')).closest('a')).toHaveAttribute('href', '/savings');
    expect(screen.getByText('Add a goal').closest('a')).toHaveAttribute('href', '/savings?add=goal#goals');
  });
});

// ─── Stock Check ────────────────────────────────────────────────────────────

function fill(values: Record<string, string>) {
  for (const [label, v] of Object.entries(values)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
  }
}

describe('Stock Check', () => {
  it('waits for numbers before showing a read', () => {
    render(<StockCheckView />);
    expect(screen.getByText('Fill in a few numbers to see the health check.')).toBeInTheDocument();
    expect(screen.queryByText(/fundamentals$/)).not.toBeInTheDocument();
  });

  it('rates clearly strong numbers as Strong, with growth and PEG lenses', () => {
    render(<StockCheckView />);
    fireEvent.change(screen.getByLabelText('Stock name (optional)'), { target: { value: 'Acme' } });
    fill({
      'P/E ratio': '12', 'ROE': '25', 'Debt / Equity': '0.2', 'Net profit margin': '15',
      'Revenue growth (YoY)': '20', 'Profit growth (YoY)': '24',
    });
    expect(screen.getByText('Strong fundamentals')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('Acme · based on 6 metrics you entered')).toBeInTheDocument();
    expect(screen.getByText('High-growth')).toBeInTheDocument();
    expect(screen.getByText('Cheap for its growth')).toBeInTheDocument();
    expect(screen.getByText(/Estimated PEG ~0.5 \(P\/E ÷ growth\)/)).toBeInTheDocument();
    expect(screen.getByText(/A “Strong” read isn’t a buy, and a “Weak” one isn’t a sell/)).toBeInTheDocument();
  });

  it('rates clearly weak numbers as Weak', () => {
    render(<StockCheckView />);
    fill({
      'P/E ratio': '-5', 'ROE': '3', 'Debt / Equity': '3', 'Interest coverage': '1',
      'Revenue growth (YoY)': '-10', 'Profit growth (YoY)': '-20',
    });
    expect(screen.getByText('Weak fundamentals')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('Shrinking')).toBeInTheDocument();
    expect(screen.getByText('looks expensive (or loss-making)')).toBeInTheDocument();
    expect(screen.getByText('carries heavy debt')).toBeInTheDocument();
  });

  it('judges by sector: a bank’s debt is skipped and an IT P/E gets more room', () => {
    render(<StockCheckView />);
    fill({ 'P/E ratio': '30', 'Debt / Equity': '8' });
    // General: P/E 30 is expensive and D/E 8 is heavy debt.
    expect(screen.getByText('Weak fundamentals')).toBeInTheDocument();
    expect(screen.getByText('based on 2 metrics you entered')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Bank / NBFC'));
    expect(screen.getByText('• Debt / Equity isn’t a meaningful signal for this sector — skipped.')).toBeInTheDocument();
    expect(screen.getByText('based on 1 metric you entered')).toBeInTheDocument();

    fireEvent.click(screen.getByText('IT / Tech'));
    expect(screen.getByText('fairly valued on earnings')).toBeInTheDocument();
    expect(screen.queryByText(/isn’t a meaningful signal/)).not.toBeInTheDocument();
  });
});
