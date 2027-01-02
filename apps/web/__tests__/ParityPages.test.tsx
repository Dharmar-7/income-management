/**
 * Phone-parity features added to the website: dashboard net worth, progress,
 * greeting and celebration; budget edit + delete confirm; report share and
 * month navigation; System/Light/Dark appearance; calendar row delete.
 * Only Clerk and the network (apiFetch) are mocked, routed by URL.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { ThemeProvider, useTheme, THEME_KEY } from '@/context/ThemeContext';
import { apiFetch } from '@/lib/api';
import { todayISO } from '@/components/ui';
import NetWorthCard from '@/app/dashboard/NetWorthCard';
import ProgressCard from '@/app/dashboard/ProgressCard';
import DashboardGreeting, { greetingFor } from '@/app/dashboard/DashboardGreeting';
import Celebration, { CELEBRATED_KEY } from '@/app/dashboard/Celebration';
import BudgetManager from '@/app/budgets/BudgetManager';
import ReportView, { latestCycle, reportShareText } from '@/app/reports/ReportView';
import AppearanceSetting from '@/app/settings/AppearanceSetting';
import CalendarManager from '@/app/calendar/CalendarManager';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
type Routes = Record<string, unknown | ((init?: RequestInit) => unknown)>;

// Prefix matching: put specific paths before general ones.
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
const bodyOf = (method: string, path: string) => JSON.parse(String(callsTo(method, path)[0][2]!.body));

// Fake only the clock (Date), leaving timers real so React Query / waitFor work.
function setNow(iso: string) {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
      'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback', 'hrtime', 'performance',
    ],
  });
}

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
});
afterEach(() => jest.useRealTimers());

// ─── Dashboard ──────────────────────────────────────────────────────────────

const overview = {
  summary: { month: 3, year: 2026, totalIncome: 0, totalExpenses: 0, totalRefunds: 0, totalInvestments: 0, netSavings: 0 },
  networth: {
    cash: 50000, investments: 150000, netWorth: 200000,
    history: [{ year: 2026, month: 1, netWorth: 100000 }, { year: 2026, month: 2, netWorth: 150000 }, { year: 2026, month: 3, netWorth: 200000 }],
  },
  streaks: {
    currentStreak: 4, longestStreak: 9, activeToday: false, unlockedCount: 1, total: 3,
    achievements: [
      { key: 'first', title: 'First Entry', icon: '🌱', unlocked: true, hint: '' },
      { key: 'week', title: 'Week Warrior', icon: '🔥', unlocked: false, hint: 'Log 7 days in a row' },
      { key: 'budget', title: 'Budget Boss', icon: '🎯', unlocked: false, hint: 'Stay under budget' },
    ],
  },
};

describe('Dashboard parity', () => {
  it('shows the net worth card with its breakdown and a bar per month', async () => {
    route({ '/dashboard/overview': overview });
    wrap(<NetWorthCard />);
    expect(await screen.findByText('💎 Net Worth')).toBeInTheDocument();
    expect(screen.getByText('₹2,00,000')).toBeInTheDocument();
    expect(screen.getByText('💵 Cash ₹50,000')).toBeInTheDocument();
    expect(screen.getByText('📊 Investments ₹1,50,000')).toBeInTheDocument();
    const bars = screen.getAllByTestId('networth-bar');
    expect(bars).toHaveLength(3);
    expect(bars[2]).toHaveStyle({ height: '100%' });
    expect(bars[0]).toHaveStyle({ height: '50%' });
  });

  it('shows the streak, the log-today hint, locked badges and the reports link', async () => {
    route({ '/dashboard/overview': overview });
    wrap(<ProgressCard />);
    expect(await screen.findByText(/4-day streak · log today to keep it going/)).toBeInTheDocument();
    expect(screen.getByText('Longest 9 days · 1/3 badges earned')).toBeInTheDocument();
    expect(screen.getByText('🌱')).toBeInTheDocument();
    expect(screen.getAllByText('🔒')).toHaveLength(2);
    expect(screen.queryByText('🔥')).not.toBeInTheDocument(); // locked badge hides its icon
    expect(screen.getByText('📈 View full reports').closest('a')).toHaveAttribute('href', '/reports');
  });

  it('drops the log-today hint once today is logged', async () => {
    route({ '/dashboard/overview': { ...overview, streaks: { ...overview.streaks, activeToday: true } } });
    wrap(<ProgressCard />);
    expect(await screen.findByText('🔥 4-day streak')).toBeInTheDocument();
  });

  it('greets by the time of day and names the summary month', async () => {
    expect([greetingFor(3), greetingFor(8), greetingFor(13), greetingFor(19), greetingFor(22)])
      .toEqual(['Still up', 'Good morning', 'Good afternoon', 'Good evening', 'Good night']);
    setNow('2026-03-10T08:30:00+05:30');
    route({ '/dashboard/overview': overview });
    wrap(<DashboardGreeting firstName="Dharmar" />);
    expect(screen.getByText('Good morning, Dharmar 👋')).toBeInTheDocument();
    expect(await screen.findByText('March 2026 summary')).toBeInTheDocument();
  });

  it('says good evening in the evening', () => {
    setNow('2026-03-10T19:15:00+05:30');
    route({ '/dashboard/overview': overview });
    wrap(<DashboardGreeting firstName={null} />);
    expect(screen.getByText('Good evening, there 👋')).toBeInTheDocument();
  });

  const birthday = { id: 'e1', title: 'My birthday', type: 'BIRTHDAY', isSelf: true, isToday: true, turning: 30 };

  it('celebrates the user’s own birthday once per day', async () => {
    route({ '/events': [birthday] });
    const first = wrap(<Celebration firstName="Dharmar" />);
    expect(await screen.findByText('Happy Birthday, Dharmar! 🎂')).toBeInTheDocument();
    expect(screen.getByText(/turning 30/)).toBeInTheDocument();
    expect(localStorage.getItem(CELEBRATED_KEY)).toBe(todayISO());
    fireEvent.click(screen.getByText('Thank you 🎉'));
    expect(screen.queryByText(/Happy Birthday/)).not.toBeInTheDocument();
    first.unmount();

    // Coming back later the same day: no second celebration.
    wrap(<Celebration firstName="Dharmar" />);
    await waitFor(() => expect(mockApi).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(screen.queryByText(/Happy Birthday/)).not.toBeInTheDocument();
  });

  it('does not celebrate someone else’s birthday or a day that isn’t today', async () => {
    route({ '/events': [{ ...birthday, isSelf: false }, { ...birthday, id: 'e2', isToday: false }] });
    wrap(<Celebration firstName="Dharmar" />);
    await waitFor(() => expect(mockApi).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem(CELEBRATED_KEY)).toBeNull();
  });
});

// ─── Budgets ────────────────────────────────────────────────────────────────

const food = { id: 'b1', amount: 5000, month: 12, year: 2026, category: { id: 'c1', name: 'Food', icon: '🍔' }, spent: 6000, remaining: -1000, percentUsed: 120 };
const fuel = { id: 'b2', amount: 3000, month: 12, year: 2026, category: { id: 'c2', name: 'Fuel', icon: '⛽' }, spent: 600, remaining: 2400, percentUsed: 20 };

describe('Budgets parity', () => {
  const routes = (extra: Routes = {}) => ({
    ...extra,
    '/budgets': { data: [food, fuel], month: 12, year: 2026 },
    '/transactions/categories': [food.category, fuel.category],
  });

  it('summarises on-track and over-budget counts', async () => {
    route(routes());
    wrap(<BudgetManager />);
    expect(await screen.findByText('1 on track · 1 over budget')).toBeInTheDocument();
  });

  it('edits a budget’s amount with category and month locked', async () => {
    route(routes({ 'PUT /budgets': {} }));
    wrap(<BudgetManager />);
    fireEvent.click(await screen.findByLabelText('Edit Food budget'));
    const dialog = screen.getByRole('dialog', { name: 'Edit Budget' });
    expect(within(dialog).getByText(/Category can’t be changed/)).toBeInTheDocument();
    expect(within(dialog).getByText('📅 December 2026')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Monthly limit (₹)'), { target: { value: '7000' } });
    fireEvent.click(within(dialog).getByText('Update Budget'));
    expect(await screen.findByText('Updated the Food budget')).toBeInTheDocument();
    expect(bodyOf('PUT', '/budgets')).toEqual({ categoryId: 'c1', amount: 7000, month: 12, year: 2026 });
  });

  it('asks before removing a budget', async () => {
    route(routes({ 'DELETE /budgets/b2': {} }));
    wrap(<BudgetManager />);
    fireEvent.click(await screen.findByLabelText('Remove Fuel budget'));
    const dialog = screen.getByRole('dialog', { name: /Delete this budget\?/ });
    expect(within(dialog).getByText(/monthly limit for Fuel will be removed/)).toBeInTheDocument();
    expect(callsTo('DELETE', '/budgets/b2')).toHaveLength(0);
    fireEvent.click(within(dialog).getByText('Delete'));
    await waitFor(() => expect(callsTo('DELETE', '/budgets/b2')).toHaveLength(1));
    expect(await screen.findByText('Removed the Fuel budget')).toBeInTheDocument();
  });

  it('cancelling the confirm keeps the budget', async () => {
    route(routes());
    wrap(<BudgetManager />);
    fireEvent.click(await screen.findByLabelText('Remove Fuel budget'));
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Cancel'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockApi.mock.calls.some(([, , i]) => i?.method === 'DELETE')).toBe(false);
  });
});

// ─── Reports ────────────────────────────────────────────────────────────────

const monthly = (startDay = 1) => ({
  month: 3, year: 2026,
  period: { start: '2026-03-01', end: '2026-03-31', startDay },
  summary: { totalIncome: 50000, totalExpenses: 34000, netSavings: 16000, transactionCount: 12 },
  topCategories: [{ category: { name: 'Food', icon: '🍔' }, total: 8000, count: 5 }],
  topMerchants: [{ merchant: 'Swiggy', total: 4000, count: 3 }],
  categoryDeltas: [],
});
const annual = {
  year: 2026,
  months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: 0, expenses: 0, savings: 0, savingsRate: i + 1 === 3 ? 32 : null })),
  totals: { income: 0, expenses: 0, savings: 0 },
};

describe('Reports parity', () => {
  const origShare = navigator.share;
  const origClipboard = navigator.clipboard;
  afterEach(() => {
    Object.defineProperty(navigator, 'share', { value: origShare, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: origClipboard, configurable: true });
  });

  it('builds the same share text as the phone', () => {
    const text = reportShareText(monthly() as never, 3, 2026);
    expect(text.split('\n')).toEqual([
      '📊 Report — March 2026', '',
      '💰 Income:      ₹50,000', '💸 Expenses:    ₹34,000', '📈 Net Savings: ₹16,000', '🔢 Transactions: 12', '',
      'Top Categories:', '  🍔 Food: ₹8,000 (5×)', '',
      'Top Merchants:', '  1. Swiggy: ₹4,000',
    ]);
  });

  it('shares with the system share sheet when available', async () => {
    setNow('2026-03-10T10:00:00+05:30');
    const share = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    route({ '/reports/monthly': monthly(), '/reports/annual': annual });
    wrap(<ReportView />);
    await screen.findByText('Top Merchants');
    fireEvent.click(screen.getByText('↗ Share report'));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].title).toBe('Velora Report — March 2026');
    expect(share.mock.calls[0][0].text).toContain('📊 Report — March 2026');
    expect(share.mock.calls[0][0].text).toContain('1. Swiggy: ₹4,000');
  });

  it('copies to the clipboard with a toast when sharing isn’t supported', async () => {
    setNow('2026-03-10T10:00:00+05:30');
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    route({ '/reports/monthly': monthly(), '/reports/annual': annual });
    wrap(<ReportView />);
    await screen.findByText('Top Merchants');
    fireEvent.click(screen.getByText('↗ Share report'));
    expect(await screen.findByText('Report copied to clipboard')).toBeInTheDocument();
    expect(writeText.mock.calls[0][0]).toContain('💰 Income:      ₹50,000');
  });

  it('steps months with ‹ › but never past the current cycle', async () => {
    setNow('2026-03-10T10:00:00+05:30');
    route({ '/reports/monthly': monthly(), '/reports/annual': annual });
    wrap(<ReportView />);
    await screen.findByText('Top Merchants');
    expect(screen.getByText('March 2026')).toBeInTheDocument();
    expect(screen.getByLabelText('Next month')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Apr' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Previous month'));
    expect(screen.getByText('February 2026')).toBeInTheDocument();
    expect(screen.getByLabelText('Next month')).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Jan' }));
    expect(screen.getByText('January 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Previous month'));
    expect(screen.getByText('December 2025')).toBeInTheDocument();
    await waitFor(() => expect(mockApi.mock.calls.some(([p]) => p === '/reports/monthly?month=12&year=2025')).toBe(true));
  });

  it('allows the next month’s cycle once a late pay day has passed', async () => {
    expect(latestCycle(28, new Date('2026-03-29T10:00:00+05:30'))).toEqual({ m: 4, y: 2026 });
    expect(latestCycle(28, new Date('2026-12-30T10:00:00+05:30'))).toEqual({ m: 1, y: 2027 });
    expect(latestCycle(1, new Date('2026-03-29T10:00:00+05:30'))).toEqual({ m: 3, y: 2026 });
    setNow('2026-03-29T10:00:00+05:30');
    route({ '/reports/monthly': monthly(28), '/reports/annual': annual });
    wrap(<ReportView />);
    await screen.findByText('Top Merchants');
    await waitFor(() => expect(screen.getByLabelText('Next month')).not.toBeDisabled());
    fireEvent.click(screen.getByLabelText('Next month'));
    expect(screen.getByText('April 2026')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Next month')).toBeDisabled());
  });

  it('shows this month’s savings rate in the caption', async () => {
    setNow('2026-03-10T10:00:00+05:30');
    route({ '/reports/monthly': monthly(), '/reports/annual': annual });
    wrap(<ReportView />);
    expect(await screen.findByText(/Savings rate \(% of income kept\) — 32% in Mar/)).toBeInTheDocument();
  });
});

// ─── Appearance ─────────────────────────────────────────────────────────────

describe('Appearance (System / Light / Dark)', () => {
  let systemDark = true;
  let listeners: ((e: MediaQueryListEvent) => void)[] = [];
  const origMatchMedia = window.matchMedia;

  beforeEach(() => {
    systemDark = true;
    listeners = [];
    document.documentElement.classList.remove('dark');
    window.matchMedia = jest.fn().mockImplementation((q: string) => ({
      media: q,
      get matches() { return systemDark; },
      addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.push(l),
      removeEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => { listeners = listeners.filter(x => x !== l); },
    })) as never;
  });
  afterEach(() => { window.matchMedia = origMatchMedia; });

  function Toggle() {
    const { toggleTheme, theme } = useTheme();
    return <button onClick={toggleTheme}>toggle ({theme})</button>;
  }
  const renderTheme = () => render(<ThemeProvider><AppearanceSetting /><Toggle /></ThemeProvider>);
  const isDark = () => document.documentElement.classList.contains('dark');
  const selected = (label: string) => screen.getByText(label).className.includes('border-indigo-500');

  it('defaults to System and follows the OS live', () => {
    renderTheme();
    expect(selected('💻 System')).toBe(true);
    expect(isDark()).toBe(true);
    act(() => { systemDark = false; listeners.forEach(l => l({ matches: false } as MediaQueryListEvent)); });
    expect(isDark()).toBe(false);
    expect(screen.getByText(/Following your system setting \(light right now\)/)).toBeInTheDocument();
  });

  it('saves Light and Dark, and System clears the saved choice', () => {
    renderTheme();
    fireEvent.click(screen.getByText('☀️ Light'));
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(isDark()).toBe(false);
    // An explicit choice ignores OS changes.
    act(() => { listeners.forEach(l => l({ matches: true } as MediaQueryListEvent)); });
    expect(isDark()).toBe(false);
    fireEvent.click(screen.getByText('🌙 Dark'));
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(isDark()).toBe(true);
    fireEvent.click(screen.getByText('💻 System'));
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(isDark()).toBe(true); // OS is dark
  });

  it('keeps an old saved value and the top-bar toggle picks the opposite explicitly', () => {
    localStorage.setItem(THEME_KEY, 'light');
    renderTheme();
    expect(selected('☀️ Light')).toBe(true);
    expect(isDark()).toBe(false);
    fireEvent.click(screen.getByText('toggle (light)'));
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(selected('🌙 Dark')).toBe(true);
  });

  it('toggling from System switches to the explicit opposite of what shows', () => {
    renderTheme();
    fireEvent.click(screen.getByText('toggle (dark)'));
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(isDark()).toBe(false);
  });
});

// ─── Calendar ───────────────────────────────────────────────────────────────

describe('Calendar row delete', () => {
  const amma = {
    id: 'e1', title: 'Amma’s birthday', type: 'BIRTHDAY', date: '1960-01-05', isSelf: false, personName: 'Amma',
    notifyDaysBefore: 1, note: null, icon: '🎂', nextOccurrence: new Date(Date.now() + 7 * 86400000).toISOString(),
    daysUntil: 7, isToday: false, turning: 67,
  };

  afterEach(() => { jest.useRealTimers(); });

  it('deletes an occasion from its row with Undo; the server delete waits for the window', async () => {
    jest.useFakeTimers();
    route({ '/calendar': [], '/events': [amma], 'DELETE /events/e1': {} });
    wrap(<CalendarManager />);
    fireEvent.click(await screen.findByLabelText('Delete Amma’s birthday'));
    expect(screen.queryByText('Amma’s birthday')).not.toBeInTheDocument();
    expect(screen.getByText('Deleted “Amma’s birthday”')).toBeInTheDocument();
    expect(callsTo('DELETE', '/events/e1')).toHaveLength(0);
    await act(async () => { jest.advanceTimersByTime(6000); });
    await waitFor(() => expect(callsTo('DELETE', '/events/e1')).toHaveLength(1));
  });

  it('Undo brings the occasion back and nothing is deleted', async () => {
    jest.useFakeTimers();
    route({ '/calendar': [], '/events': [amma], 'DELETE /events/e1': {} });
    wrap(<CalendarManager />);
    fireEvent.click(await screen.findByLabelText('Delete Amma’s birthday'));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Amma’s birthday')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(callsTo('DELETE', '/events/e1')).toHaveLength(0);
  });

  it('clicking the row itself still opens the editor', async () => {
    route({ '/calendar': [], '/events': [amma] });
    wrap(<CalendarManager />);
    fireEvent.click(await screen.findByText('Amma’s birthday'));
    expect(screen.getByRole('dialog', { name: 'Edit occasion' })).toBeInTheDocument();
  });
});
