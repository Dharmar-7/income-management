import { auth } from '@clerk/nextjs/server';

// Fund Check's data source: AMFI NAVs via the free mfapi.in service. It sends no
// CORS headers, so the browser can't call it directly; this thin pass-through
// does. Signed-in users only, one fixed upstream host, validated inputs, and
// nothing touches our database. (The phone app calls mfapi.in directly.)
//
//   GET /api/funds?q=parag flexi   → [{ schemeCode, schemeName }]
//   GET /api/funds?code=122639     → { meta, data: [{ date: 'dd-mm-yyyy', nav }] }

const UPSTREAM = 'https://api.mfapi.in/mf';
const TIMEOUT_MS = 12_000;

async function upstream(path: string): Promise<Response> {
  const res = await fetch(`${UPSTREAM}${path}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'VeloraFundCheck/1.0' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return res;
}

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ message: 'Sign in to use Fund Check.' }, { status: 401 });

  const url = new URL(request.url);
  const q = url.searchParams.get('q');
  const code = url.searchParams.get('code');

  try {
    if (code != null) {
      if (!/^\d{1,7}$/.test(code)) return Response.json({ message: 'Invalid scheme code.' }, { status: 400 });
      const body = await (await upstream(`/${code}`)).json();
      if (!body || !Array.isArray(body.data) || body.data.length === 0) {
        return Response.json({ message: 'No NAV history found for that fund.' }, { status: 404 });
      }
      return Response.json(
        { meta: body.meta ?? {}, data: body.data },
        // NAVs change once a day; let the browser reuse it for an hour.
        { headers: { 'Cache-Control': 'private, max-age=3600' } },
      );
    }
    if (q != null) {
      const term = q.trim();
      if (term.length < 2 || term.length > 80) return Response.json({ message: 'Type 2–80 characters.' }, { status: 400 });
      const body = await (await upstream(`/search?q=${encodeURIComponent(term)}`)).json();
      return Response.json(Array.isArray(body) ? body.slice(0, 200) : [], {
        headers: { 'Cache-Control': 'private, max-age=3600' },
      });
    }
    return Response.json({ message: 'Pass q (search) or code (NAV history).' }, { status: 400 });
  } catch {
    return Response.json({ message: 'The fund data service didn’t respond. Try again in a moment.' }, { status: 502 });
  }
}
