/**
 * useLocalPref: per-browser settings. A save made before the first read
 * finishes must stick (found while porting the Investment Coach).
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalPref } from '@/lib/localPref';

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

beforeEach(() => localStorage.clear());

it('reads the stored value', async () => {
  localStorage.setItem('k', JSON.stringify({ a: 1 }));
  const { result } = renderHook(() => useLocalPref('k', { a: 0 }), { wrapper });
  await waitFor(() => expect(result.current.value).toEqual({ a: 1 }));
});

it('falls back to the default when the stored value is corrupt', async () => {
  localStorage.setItem('k', '{not json');
  const { result } = renderHook(() => useLocalPref('k', 'default'), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.value).toBe('default');
});

it('keeps a save made while the first read is still in flight', async () => {
  localStorage.setItem('k', '"old"');
  const { result } = renderHook(() => useLocalPref('k', 'none'), { wrapper });
  act(() => result.current.set('new')); // immediately, before the read settles
  await act(() => new Promise(r => setTimeout(r, 30)));
  expect(result.current.value).toBe('new');
  expect(localStorage.getItem('k')).toBe('"new"');
});
