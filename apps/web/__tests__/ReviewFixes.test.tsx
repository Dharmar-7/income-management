/**
 * Regression tests for bugs found reviewing the ported web pages:
 * - "today" was the UTC date, so in India before 05:30 forms defaulted to
 *   (and capped at) yesterday, and due labels were a day off;
 * - a stored preference of the wrong kind crashed the page using it.
 */
process.env.TZ = 'Asia/Kolkata';

import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { daysFromToday, dueLabel, todayISO } from '@/components/ui';
import { useLocalPref } from '@/lib/localPref';
import { useFirstWeekPlan, useTrimmed } from '@/lib/safetyNet';
import { useSavedArticles } from '@/lib/explore';
import { apiFetch } from '@/lib/api';
import { ToastProvider } from '@/context/ToastContext';
import CalendarManager from '@/app/calendar/CalendarManager';

jest.mock('@clerk/nextjs', () => ({ useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }) }));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

describe('local "today" (IST)', () => {
  afterEach(() => jest.useRealTimers());

  it('todayISO is the local date, not the UTC one, just after midnight', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-04T19:00:00Z')); // 00:30 on 5 Dec in IST
    expect(todayISO()).toBe('2026-12-05');
  });

  it('dueLabel counts calendar days, not 24-hour blocks', () => {
    // Due date as the server stores it (midnight UTC on 6 Dec); it's 03:00 on 5 Dec in IST.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-04T21:30:00Z'));
    expect(dueLabel('2026-12-06T00:00:00.000Z')).toBe('Due tomorrow');
    expect(dueLabel('2026-12-05T00:00:00.000Z')).toBe('Due today');
    expect(dueLabel('2026-12-04T00:00:00.000Z')).toBe('Overdue 1d');
    expect(daysFromToday('2026-12-10T00:00:00.000Z')).toBe(5);
  });
});

describe('stored preferences of the wrong kind', () => {
  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
  }
  beforeEach(() => localStorage.clear());

  it('falls back to the default when the stored JSON has the wrong type', async () => {
    localStorage.setItem('list', '{"a":1}');
    localStorage.setItem('obj', '[1,2]');
    localStorage.setItem('num', '"7"');
    const list = renderHook(() => useLocalPref<string[]>('list', []), { wrapper });
    const obj = renderHook(() => useLocalPref<Record<string, boolean>>('obj', {}), { wrapper });
    const num = renderHook(() => useLocalPref<number>('num', 3), { wrapper });
    await waitFor(() => expect(list.result.current.loading).toBe(false));
    await waitFor(() => expect(obj.result.current.loading).toBe(false));
    await waitFor(() => expect(num.result.current.loading).toBe(false));
    expect(list.result.current.value).toEqual([]);
    expect(obj.result.current.value).toEqual({});
    expect(num.result.current.value).toBe(3);
  });

  it('Safety Net trim / first-week lists survive a non-array value', async () => {
    localStorage.setItem('velora-safety-trim', '{"x":true}');
    localStorage.setItem('velora-first-week-plan', '5');
    const trim = renderHook(() => useTrimmed(), { wrapper });
    const plan = renderHook(() => useFirstWeekPlan(), { wrapper });
    await waitFor(() => expect(trim.result.current.trimmed).toEqual([]));
    await waitFor(() => expect(plan.result.current.done).toEqual([]));
    expect(() => trim.result.current.toggleTrim('Rent')).not.toThrow();
  });

  it('saved lists skip junk entries instead of crashing', async () => {
    localStorage.setItem('velora-saved-articles', JSON.stringify([null, 'x', { id: 'a', title: 'T', savedAt: 1 }]));
    const { result } = renderHook(() => useSavedArticles(), { wrapper });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.isSaved('a')).toBe(true);
  });
});

describe('Calendar timeline', () => {
  it('groups items by their local (IST) day, matching the day heading', async () => {
    const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
    // A bill on 20 Dec, and a reminder at 01:30 IST on 21 Dec (still 20 Dec in UTC).
    mockApi.mockImplementation(async (path: string) => (path.startsWith('/calendar') ? [
      { date: '2026-12-20T00:00:00.000Z', kind: 'bill', title: 'Rent', amount: 100, icon: '🏠' },
      { date: '2026-12-20T20:00:00.000Z', kind: 'reminder', title: 'Call Amma', amount: null, icon: '🔔' },
    ] : []) as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ToastProvider><CalendarManager /></ToastProvider></QueryClientProvider>);
    await screen.findByText('Call Amma');
    const label = (d: string) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    const rentCard = screen.getByText('Rent').closest('div.p-4') as HTMLElement;
    const amCard = screen.getByText('Call Amma').closest('div.p-4') as HTMLElement;
    expect(rentCard).not.toBe(amCard);
    expect(amCard).toHaveTextContent(label('2026-12-20T20:00:00.000Z'));
  });
});
