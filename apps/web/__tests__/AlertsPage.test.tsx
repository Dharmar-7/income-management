/**
 * Web Alerts page: the account's alert switches (GET/PATCH /notifications/prefs),
 * the same settings the phone's 🔔 Alerts screen edits.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import AlertsView, { nextCategories } from '@/app/alerts/AlertsView';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;

const PREFS = {
  notifyJobs: true, notifyNews: true, newsCategories: [] as string[],
  notifyBills: true, notifyBudgets: false, quietOvernight: false,
};

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

beforeEach(() => mockApi.mockReset());

describe('nextCategories', () => {
  it('treats [] as all, and all or none back to []', () => {
    expect(nextCategories([], 'tech')).toEqual(['markets', 'science']);
    expect(nextCategories(['markets', 'science'], 'tech')).toEqual([]);
    expect(nextCategories(['tech'], 'tech')).toEqual([]);
    expect(nextCategories(['tech'], 'markets')).toEqual(['markets', 'tech']);
  });
});

describe('AlertsView', () => {
  it('shows the saved switches and saves a change', async () => {
    mockApi.mockImplementation(async (_path: string, _t: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return { ...PREFS, ...JSON.parse(String(init.body)) } as never;
      return PREFS as never;
    });
    wrap(<AlertsView />);

    const budgets = await screen.findByRole('switch', { name: /Budget warnings/ });
    expect(budgets).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: /Job alerts/ })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(budgets);
    await waitFor(() => expect(budgets).toHaveAttribute('aria-checked', 'true'));
    expect(mockApi).toHaveBeenCalledWith('/notifications/prefs', 'tok', {
      method: 'PATCH', body: JSON.stringify({ notifyBudgets: true }),
    });
  });

  it('news category chips save the narrowed list', async () => {
    mockApi.mockImplementation(async (_path: string, _t: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return { ...PREFS, ...JSON.parse(String(init.body)) } as never;
      return PREFS as never;
    });
    wrap(<AlertsView />);

    const tech = await screen.findByRole('button', { name: /Tech/ });
    expect(tech).toHaveAttribute('aria-pressed', 'true'); // [] = all on
    fireEvent.click(tech);
    await waitFor(() => expect(tech).toHaveAttribute('aria-pressed', 'false'));
    expect(mockApi).toHaveBeenCalledWith('/notifications/prefs', 'tok', {
      method: 'PATCH', body: JSON.stringify({ newsCategories: ['markets', 'science'] }),
    });
  });

  it('rolls back and says so when a save fails', async () => {
    mockApi.mockImplementation(async (_path: string, _t: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') throw new Error('offline');
      return PREFS as never;
    });
    wrap(<AlertsView />);

    const quiet = await screen.findByRole('switch', { name: /Quiet hours/ });
    fireEvent.click(quiet);
    expect(await screen.findByText(/Couldn’t save that/)).toBeInTheDocument();
    expect(quiet).toHaveAttribute('aria-checked', 'false');
  });

  it('hides the category chips while the news briefing is off', async () => {
    mockApi.mockResolvedValue({ ...PREFS, notifyNews: false } as never);
    wrap(<AlertsView />);
    await screen.findByRole('switch', { name: /News briefing/ });
    expect(screen.queryByRole('button', { name: /Science/ })).not.toBeInTheDocument();
  });
});
