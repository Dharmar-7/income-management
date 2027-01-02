import { JobsService } from './jobs.service';

// Fake provider responses keyed by URL; everything else 404s (contributes nothing).
function mockFetch(routes: { match: RegExp; body: unknown }[]) {
  const calls: string[] = [];
  global.fetch = jest.fn(async (url: any) => {
    const u = String(url);
    calls.push(u);
    const r = routes.find(x => x.match.test(u));
    return { ok: !!r, json: async () => r?.body } as any;
  }) as any;
  return calls;
}

const remoteokJobs = Array.from({ length: 80 }, (_, i) => ({
  id: `r${i}`, position: `Developer ${i}`, company: 'RemoteCo', url: `https://remoteok.com/${i}`,
  date: new Date(Date.UTC(2026, 11, 28, 0, i)).toISOString(), tags: [],
}));
const careerjetJp = {
  type: 'JOBS',
  jobs: [
    { url: 'https://cj/jp/1', title: 'Developer Tokyo', company: 'JpCo', locations: 'Tokyo', date: '2026年12月1日' },
    { url: 'https://cj/jp/2', title: 'Developer Osaka', company: 'JpCo2', locations: 'Osaka', date: '' },
  ],
};

describe('JobsService.search', () => {
  const env = { ...process.env };
  const realFetch = global.fetch;
  beforeEach(() => {
    process.env = { ...env, CAREERJET_API_KEY: 'k' };
    delete process.env.ADZUNA_APP_ID; delete process.env.JOOBLE_API_KEY;
  });
  afterAll(() => { process.env = env; global.fetch = realFetch; });

  it('picked countries return only those countries (no worldwide remote boards) and report per-country counts', async () => {
    const calls = mockFetch([
      { match: /remoteok\.com\/api/, body: [{}, ...remoteokJobs] },
      { match: /careerjet.*locale_code=ja_JP/, body: careerjetJp },
    ]);
    const res = await new JobsService().search({ what: 'developer', country: 'jp,kr' } as any);
    expect(calls.some(u => /remoteok|remotive|arbeitnow/.test(u))).toBe(false);
    expect(res.jobs.map(j => j.title)).toEqual(expect.arrayContaining(['Developer Tokyo', 'Developer Osaka']));
    expect(res.jobs.every(j => j.source === 'Careerjet')).toBe(true);
    expect(res.countries).toEqual({ jp: 2, kr: 0 });
  });

  it('All mixes the boards with countries fairly, so undated country jobs are not cut by the cap', async () => {
    mockFetch([
      { match: /remoteok\.com\/api/, body: [{}, ...remoteokJobs] },
      { match: /careerjet.*locale_code=en_IN/, body: careerjetJp },
    ]);
    const res = await new JobsService().search({ what: 'developer', country: 'all' } as any);
    expect(res.jobs).toHaveLength(60);
    expect(res.jobs.map(j => j.title)).toEqual(expect.arrayContaining(['Developer Tokyo', 'Developer Osaka']));
    expect(res.jobs.some(j => j.source === 'RemoteOK')).toBe(true);
    expect(Object.keys(res.countries).sort()).toEqual(['au', 'ca', 'gb', 'in', 'us']);
  });

  it('Remote searches only the boards and keeps remote jobs', async () => {
    const calls = mockFetch([{ match: /remoteok\.com\/api/, body: [{}, ...remoteokJobs] }]);
    const res = await new JobsService().search({ what: 'developer', remote: true } as any);
    expect(calls.some(u => /careerjet|adzuna/.test(u))).toBe(false);
    expect(res.jobs.length).toBeGreaterThan(0);
    expect(res.jobs.every(j => j.remote)).toBe(true);
    expect(res.countries).toEqual({});
  });
});
