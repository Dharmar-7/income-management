'use client';

import { rankSchemes, type SchemeHit } from '@income/core/fundEval';

// Fund Check data for the website, through our own /api/funds pass-through
// (AMFI NAVs via mfapi.in, which a browser can't call directly). Same-origin,
// so the Clerk session cookie signs the request.

export interface FundHistory {
  meta: { scheme_name?: string; scheme_category?: string; fund_house?: string; scheme_code?: number };
  data: { date: string; nav: string }[];
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ?? 'Couldn’t reach the fund data service.');
  return body as T;
}

export async function searchFunds(q: string): Promise<SchemeHit[]> {
  return rankSchemes(await getJson<unknown>(`/api/funds?q=${encodeURIComponent(q.trim())}`));
}

export function fundHistory(code: number): Promise<FundHistory> {
  return getJson<FundHistory>(`/api/funds?code=${code}`);
}
