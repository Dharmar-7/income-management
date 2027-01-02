import { rankSchemes, type SchemeHit } from '@/lib/fundEval';

// Fund Check data on the phone: AMFI NAVs straight from the free mfapi.in
// service (apps aren't bound by browser CORS, so no server hop — and nothing
// touches our database). The website goes through its own /api/funds instead.

const BASE = 'https://api.mfapi.in/mf';
const TIMEOUT_MS = 12_000;

export interface FundHistory {
  meta: { scheme_name?: string; scheme_category?: string; fund_house?: string; scheme_code?: number };
  data: { date: string; nav: string }[];
}

async function getJson<T>(path: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) throw new Error('bad status');
    return (await res.json()) as T;
  } catch {
    throw new Error('The fund data service didn’t respond. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
}

export async function searchFunds(q: string): Promise<SchemeHit[]> {
  const term = q.trim().slice(0, 80);
  return rankSchemes(await getJson<unknown>(`/search?q=${encodeURIComponent(term)}`));
}

export async function fundHistory(code: number): Promise<FundHistory> {
  const body = await getJson<FundHistory>(`/${Math.trunc(code)}`);
  if (!body || !Array.isArray(body.data) || body.data.length === 0) {
    throw new Error('No NAV history found for that fund.');
  }
  return { meta: body.meta ?? {}, data: body.data };
}
