/**
 * Tests for the web Safety Net (page, first-week plan, Emergency Mode panel and
 * its Settings switch). Real React Query; Clerk and apiFetch are mocked and
 * routed by URL. Choices live in localStorage, cleared between tests.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import SafetyNetManager from '@/app/safety-net/SafetyNetManager';
import EmergencyModeSetting from '@/app/settings/EmergencyModeSetting';
import EmergencyModePanel from '@/components/EmergencyModePanel';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;

function route(routes: Record<string, unknown>) {
  mockApi.mockImplementation(async (path: string) => {
    const key = Object.keys(routes).find(k => path.startsWith(k));
    if (!key) throw new Error(`unmocked GET ${path}`);
    return routes[key] as never;
  });
}

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

// Fund estimate = cash 60,000 + mutual funds 40,000 (the FD is locked, so left out) = 1,00,000.
// Essential = Groceries 10,000 + Utilities 5,000 + uncategorised 5,000 = 20,000/mo.
// Optional = Food & Dining 4,000 + Shopping 6,000 = 10,000/mo; SIPs 5,000/mo.
// Runway: 1,00,000 ÷ 20,000 = 5.0 mo; as-is: 1,00,000 ÷ 35,000 = 2.9 mo.
const SAMPLE = {
  '/cash/balance': { balance: 60000, totalIn: 90000, totalOut: 30000 },
  '/savings': [
    { id: 's1', type: 'MUTUAL_FUNDS', currentValue: 40000, sipAmount: 5000 },
    { id: 's2', type: 'FD', currentValue: 100000, sipAmount: null },
  ],
  '/loans': [
    { id: 'l1', name: 'Bike loan', emiAmount: 8000, emiDay: 5, isActive: true },
    { id: 'l2', name: 'Old loan', emiAmount: 3000, emiDay: 9, isActive: false },
  ],
  '/recurring': [
    {
      id: 'r1', name: 'Electricity', amount: 2000, type: 'DEBIT', frequency: 'MONTHLY', isActive: true,
      nextDueDate: '2026-12-10', category: { name: 'Utilities', icon: '💡' },
    },
    {
      id: 'r2', name: 'Streaming', amount: 500, type: 'DEBIT', frequency: 'MONTHLY', isActive: true,
      nextDueDate: '2026-12-12', category: { name: 'Entertainment', icon: '🎬' },
    },
  ],
  '/reports/category-averages?months=3': {
    months: 3,
    perCategory: [
      { name: 'Groceries', icon: '🛒', avgMonthly: 10000 },
      { name: 'Utilities', icon: '💡', avgMonthly: 5000 },
      { name: 'Food & Dining', icon: '🍽️', avgMonthly: 4000 },
      { name: 'Shopping', icon: '🛍️', avgMonthly: 6000 },
    ],
    totalAvgMonthly: 30000,
    uncategorizedAvgMonthly: 5000,
  },
};

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
  route(SAMPLE);
});

const runway = () => screen.getByTestId('runway-months');

describe('Safety Net page', () => {
  it('shows the runway, fund estimate, split and fixed commitments from the data', async () => {
    wrap(<SafetyNetManager />);
    await waitFor(() => expect(runway()).toHaveTextContent('5.0 mo'));
    expect(screen.getByText('A decent buffer. Aim for 6 months to feel safe.')).toBeInTheDocument();
    expect(screen.getByText('Keeping everything as you spend now: 2.9 mo')).toBeInTheDocument();

    expect(screen.getByTestId('fund-amount')).toHaveTextContent('₹1,00,000');
    expect(screen.getByText('Smart estimate')).toBeInTheDocument();
    expect(screen.getByText(/Cash in hand ₹60,000 · Liquid investments ₹40,000/)).toBeInTheDocument();

    expect(screen.getByTestId('essential-monthly')).toHaveTextContent('₹20,000');
    expect(screen.getByTestId('optional-monthly')).toHaveTextContent('₹10,000');
    expect(screen.getByText('avg / mo · 3 mo')).toBeInTheDocument();
    expect(screen.getByText('Counted')).toBeInTheDocument(); // uncategorised row

    // Active EMI 8,000 + essential recurring 2,000 (Streaming is optional, old loan inactive).
    expect(screen.getByTestId('commitments-total')).toHaveTextContent('₹10,000');
    expect(screen.getByText('Pause SIP investments')).toBeInTheDocument();
  });

  it('saves a custom fund in this browser and can go back to the estimate', async () => {
    wrap(<SafetyNetManager />);
    await waitFor(() => expect(runway()).toHaveTextContent('5.0 mo'));

    fireEvent.click(screen.getByText('Edit'));
    const input = screen.getByLabelText('Emergency fund');
    expect(input).toHaveValue('100000');
    fireEvent.change(input, { target: { value: '₹1,20,000' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(runway()).toHaveTextContent('6.0 mo'));
    expect(screen.getByText('Your number')).toBeInTheDocument();
    expect(screen.getByTestId('fund-amount')).toHaveTextContent('₹1,20,000');
    expect(localStorage.getItem('velora-safety-fund')).toBe('120000');
    expect(screen.getByText('You’re well cushioned — 6+ months of essentials covered.')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Edit'));
    fireEvent.click(screen.getByText('Use estimate (₹1,00,000)'));
    await waitFor(() => expect(runway()).toHaveTextContent('5.0 mo'));
    expect(localStorage.getItem('velora-safety-fund')).toBeNull();
  });

  it('reads a fund already saved in this browser', async () => {
    localStorage.setItem('velora-safety-fund', '40000');
    wrap(<SafetyNetManager />);
    await waitFor(() => expect(runway()).toHaveTextContent('2.0 mo'));
    expect(screen.getByText('This is thin. Building even one more month makes a real difference.')).toBeInTheDocument();
  });

  it('flipping a category between essential and optional changes the runway', async () => {
    wrap(<SafetyNetManager />);
    await waitFor(() => expect(runway()).toHaveTextContent('5.0 mo'));

    fireEvent.click(screen.getByRole('button', { name: /^Groceries: Essential/ }));
    // Essential drops to 10,000/mo → 1,00,000 ÷ 10,000 = 10.0 mo.
    await waitFor(() => expect(runway()).toHaveTextContent('10.0 mo'));
    expect(screen.getByTestId('essential-monthly')).toHaveTextContent('₹10,000');
    expect(screen.getByTestId('optional-monthly')).toHaveTextContent('₹20,000');
    expect(JSON.parse(localStorage.getItem('velora-essential-overrides')!)).toEqual({ Groceries: false });
    // Now optional, it becomes a trim lever too.
    expect(screen.getByLabelText('Cut Groceries')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Groceries: Optional/ }));
    await waitFor(() => expect(runway()).toHaveTextContent('5.0 mo'));
  });

  it('a trim lever shows the what-if runway', async () => {
    wrap(<SafetyNetManager />);
    await waitFor(() => expect(runway()).toHaveTextContent('5.0 mo'));
    expect(screen.queryByTestId('trim-banner')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Cut Shopping'));
    // Burn = 20,000 essential + 4,000 dining + 5,000 SIP = 29,000 → 3.4 mo.
    await waitFor(() => expect(screen.getByTestId('trim-banner')).toHaveTextContent('Cutting these → 3.4 mo (was 2.9 mo)'));
    expect(screen.getByLabelText('Cut Shopping')).toBeChecked();
    expect(JSON.parse(localStorage.getItem('velora-safety-trim')!)).toEqual(['cat:Shopping']);
    // The headline runway (essentials only) doesn't move.
    expect(runway()).toHaveTextContent('5.0 mo');

    fireEvent.click(screen.getByLabelText('Cut Shopping'));
    await waitFor(() => expect(screen.queryByTestId('trim-banner')).not.toBeInTheDocument());
  });

  it('ticks first-week tasks and remembers them', async () => {
    wrap(<SafetyNetManager />);
    await screen.findByText('📋 Your first-week plan');
    expect(screen.getByTestId('first-week-count')).toHaveTextContent('0 / 7');

    fireEvent.click(screen.getByLabelText('Mark done: Know your runway'));
    await waitFor(() => expect(screen.getByTestId('first-week-count')).toHaveTextContent('1 / 7'));
    expect(screen.getByLabelText('Mark not done: Know your runway')).toBeChecked();
    expect(JSON.parse(localStorage.getItem('velora-first-week-plan')!)).toEqual(['runway']);

    fireEvent.click(screen.getByLabelText('Mark not done: Know your runway'));
    await waitFor(() => expect(screen.getByTestId('first-week-count')).toHaveTextContent('0 / 7'));
  });

  it('shows a retry when the numbers fail to load', async () => {
    mockApi.mockRejectedValue(new Error('down'));
    wrap(<SafetyNetManager />);
    expect(await screen.findByText('Couldn’t load your numbers')).toBeInTheDocument();
    // No fake "0 months" runway while the numbers are missing.
    expect(screen.queryByTestId('runway-months')).not.toBeInTheDocument();
    mockApi.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(mockApi).toHaveBeenCalled());
  });
});

describe('Emergency Mode', () => {
  it('the Settings switch turns the dashboard survival panel on and off', async () => {
    wrap(<><EmergencyModeSetting /><EmergencyModePanel /></>);
    const toggle = await screen.findByRole('switch', { name: '🛟 Emergency Mode' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('🛟 EMERGENCY MODE')).not.toBeInTheDocument();
    expect(mockApi).not.toHaveBeenCalled(); // nothing loads while it's off

    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(localStorage.getItem('velora-emergency-mode-enabled')).toBe('1');
    expect(await screen.findByText('🛟 EMERGENCY MODE')).toBeInTheDocument();
    expect(await screen.findByText('5.0 mo')).toBeInTheDocument();
    expect(screen.getByText('≈ ₹20,000 / month to cover')).toBeInTheDocument();
    expect(screen.getByText('0/7 ›')).toBeInTheDocument();

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.queryByText('🛟 EMERGENCY MODE')).not.toBeInTheDocument());
    expect(localStorage.getItem('velora-emergency-mode-enabled')).toBe('0');
  });

  it('nudges to set a fund when there is nothing to compute yet', async () => {
    localStorage.setItem('velora-emergency-mode-enabled', '1');
    route({
      ...SAMPLE,
      '/cash/balance': { balance: 0, totalIn: 0, totalOut: 0 },
      '/savings': [],
    });
    wrap(<EmergencyModePanel />);
    expect(await screen.findByText('Set your emergency fund to see how long you could go without income ›')).toBeInTheDocument();
  });
});
