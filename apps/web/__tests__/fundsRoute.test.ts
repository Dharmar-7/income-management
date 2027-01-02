/**
 * @jest-environment node
 *
 * /api/funds pass-through: signed-in only, validated input, one upstream host.
 */
import { GET } from '@/app/api/funds/route';
import { auth } from '@clerk/nextjs/server';

jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn() }));
const mockAuth = auth as unknown as jest.Mock;
const realFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  mockAuth.mockResolvedValue({ userId: 'u1' });
  fetchMock = jest.fn();
  global.fetch = fetchMock as never;
});
afterAll(() => { global.fetch = realFetch; });

const call = (qs: string) => GET(new Request(`http://localhost/api/funds${qs}`));
const ok = (body: unknown) => ({ ok: true, json: async () => body });

describe('/api/funds', () => {
  it('refuses signed-out users without calling upstream', async () => {
    mockAuth.mockResolvedValue({ userId: null });
    const res = await call('?q=hdfc');
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches mfapi with an encoded term', async () => {
    fetchMock.mockResolvedValue(ok([{ schemeCode: 1, schemeName: 'A' }]));
    const res = await call('?q=parag%20flexi');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ schemeCode: 1, schemeName: 'A' }]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.mfapi.in/mf/search?q=parag%20flexi');
  });

  it('returns NAV history for a numeric code only', async () => {
    fetchMock.mockResolvedValue(ok({ meta: { scheme_name: 'A' }, data: [{ date: '01-01-2026', nav: '10' }], status: 'SUCCESS' }));
    const res = await call('?code=122639');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ meta: { scheme_name: 'A' }, data: [{ date: '01-01-2026', nav: '10' }] });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.mfapi.in/mf/122639');

    for (const bad of ['?code=../etc', '?code=12a', '?code=12345678', '?q=a', '?']) {
      fetchMock.mockClear();
      expect((await call(bad)).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it('404s an empty history and 502s when upstream fails', async () => {
    fetchMock.mockResolvedValue(ok({ meta: {}, data: [] }));
    expect((await call('?code=1')).status).toBe(404);
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    expect((await call('?code=1')).status).toBe(502);
    fetchMock.mockRejectedValue(new Error('timeout'));
    expect((await call('?q=hdfc')).status).toBe(502);
  });
});
