/**
 * Tests for the web Jobs page: the GET /jobs query it sends, saving jobs,
 * Applied / Hide marks, the country picker cap, saved searches, remembered
 * filters and the ?q= deep link. Real React Query; Clerk and apiFetch mocked.
 * Everything else lives in localStorage, cleared between tests.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import JobsView, { buildJobsQuery, suggestRoles } from '@/app/jobs/JobsView';
import type { Job } from '@/lib/explore';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;

// These are full-page flows; give them headroom on a busy machine.
jest.setTimeout(20_000);

const job = (id: string, title: string, extra: Partial<Job> = {}): Job => ({
  id, title, company: 'Acme', location: 'Tokyo', remote: false, salary: null, type: null,
  category: null, description: null, source: 'Adzuna', url: `https://example.com/${id}`,
  postedAt: new Date().toISOString(), ...extra,
});

let jobs: Job[] = [];

beforeEach(() => {
  localStorage.clear();
  mockApi.mockReset();
  jobs = [job('j1', 'React Developer'), job('j2', 'Senior React Engineer')];
  mockApi.mockImplementation(async (path: string) => {
    if (path.startsWith('/jobs?')) return { jobs, count: jobs.length, sources: ['Adzuna'] } as never;
    throw new Error(`unmocked ${path}`);
  });
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

const lastPath = () => mockApi.mock.calls[mockApi.mock.calls.length - 1][0] as string;
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');

async function search(role = 'React') {
  fireEvent.change(screen.getByLabelText('Role or keyword'), { target: { value: role } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await screen.findByText('React Developer');
}

describe('helpers', () => {
  it('builds the same query as the phone', () => {
    expect(buildJobsQuery({ what: 'dev', where: 'remote', level: 'any', type: 'any' }))
      .toBe('/jobs?what=dev&remote=true&sortByDate=true');
    expect(buildJobsQuery({ what: '', company: 'TCS', where: 'in,jp', level: 'mid', type: 'any', salaryMin: 100 }, 3))
      .toBe('/jobs?company=TCS&country=in%2Cjp&level=mid&salaryMin=100&sortByDate=true&page=3');
  });

  it('suggests roles, prefix matches first', () => {
    expect(suggestRoles('data')[0]).toBe('Data Engineer');
    expect(suggestRoles('')).toEqual([]);
  });
});

describe('Jobs page', () => {
  it('shows the empty prompt before a search', () => {
    wrap(<JobsView />);
    expect(screen.getByText('Find your next role')).toBeInTheDocument();
    expect(mockApi).not.toHaveBeenCalled();
  });

  it('sends role, company and every filter in the query string, and remembers the filters', async () => {
    wrap(<JobsView />);
    fireEvent.change(screen.getByLabelText('Role or keyword'), { target: { value: 'React' } });
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Acme' } });
    fireEvent.click(screen.getByRole('button', { name: /All major markets/, expanded: false }));

    const filters = screen.getByTestId('filters');
    fireEvent.click(within(filters).getByRole('button', { name: 'Contract' }));
    fireEvent.click(within(filters).getByRole('button', { name: 'Senior' }));
    fireEvent.change(within(filters).getByLabelText('Minimum salary'), { target: { value: '50,000' } });

    // Location: pick Japan in the country picker.
    fireEvent.click(within(filters).getByRole('button', { name: /All major markets/ }));
    const dialog = screen.getByRole('dialog', { name: 'Location' });
    fireEvent.change(within(dialog).getByLabelText('Search countries'), { target: { value: 'japan' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Japan' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show 1 country' }));

    fireEvent.click(screen.getByRole('button', { name: 'Show results' }));
    await screen.findByText('React Developer');
    expect(lastPath()).toBe('/jobs?what=React&company=Acme&country=jp&level=senior&type=contract&salaryMin=50000&sortByDate=true');
    expect(stored('velora-jobs-filters')).toMatchObject({ where: 'jp', level: 'senior', type: 'contract', salary: '50,000' });
  });

  it('uses filters remembered from a previous visit', async () => {
    localStorage.setItem('velora-jobs-filters', JSON.stringify({ where: 'all', level: 'junior', type: 'bogus' }));
    wrap(<JobsView />);
    await screen.findByText(/All major markets/);
    await search();
    expect(lastPath()).toBe('/jobs?what=React&country=all&level=junior&sortByDate=true');
  });

  it('saves a job with the star', async () => {
    wrap(<JobsView />);
    await search();
    fireEvent.click(screen.getByRole('button', { name: 'Save React Developer' }));
    await screen.findByRole('button', { name: 'Remove React Developer from saved' });
    expect(stored('velora-saved-jobs')).toEqual([expect.objectContaining({ id: 'j1', title: 'React Developer' })]);
  });

  it('marks a job applied into the tracker and lets you change its stage', async () => {
    wrap(<JobsView />);
    await search();
    const card = screen.getByText('React Developer').closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Mark applied' }));
    await within(card).findByRole('button', { name: '✓ Applied' });
    expect(stored('velora-job-tracker')).toEqual([expect.objectContaining({ id: 'j1', stage: 'applied' })]);

    fireEvent.click(screen.getByRole('button', { name: /My applications \(1\)/ }));
    const stages = await screen.findByRole('group', { name: 'Stage for React Developer' });
    fireEvent.click(within(stages).getByRole('button', { name: 'Interviewing' }));
    await waitFor(() => expect(stored('velora-job-tracker')[0].stage).toBe('interviewing'));
  });

  it('hides a job, and shows it again with the toggle', async () => {
    wrap(<JobsView />);
    await search();
    const card = screen.getByText('React Developer').closest('article')!;
    fireEvent.click(within(card).getByRole('button', { name: '🙈 Hide' }));
    await waitFor(() => expect(screen.queryByText('React Developer')).not.toBeInTheDocument());
    expect(screen.getByText('Senior React Engineer')).toBeInTheDocument();
    expect(stored('velora-job-status')).toEqual({ j1: 'hidden' });

    fireEvent.click(screen.getByRole('button', { name: '1 hidden, show' }));
    expect(await screen.findByText('React Developer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unhide' })).toBeInTheDocument();
  });

  it('searches All major markets by default', async () => {
    wrap(<JobsView />);
    await search();
    expect(lastPath()).toBe('/jobs?what=React&country=all&sortByDate=true');
  });

  it('moves an old saved Remote default to All once, but keeps Remote chosen since', async () => {
    localStorage.setItem('velora-jobs-filters', JSON.stringify({ where: 'remote', level: 'junior' }));
    const { unmount } = wrap(<JobsView />);
    await screen.findByRole('button', { name: /All major markets · \+1/ }); // saved filters loaded
    await search();
    expect(lastPath()).toBe('/jobs?what=React&country=all&level=junior&sortByDate=true');
    unmount();

    localStorage.setItem('velora-jobs-filters', JSON.stringify({ v: 2, where: 'remote' }));
    wrap(<JobsView />);
    await screen.findAllByText(/🌍 Remote/);
    await search();
    expect(lastPath()).toBe('/jobs?what=React&remote=true&sortByDate=true');
  });

  it('says when a picked country returned no jobs', async () => {
    localStorage.setItem('velora-jobs-filters', JSON.stringify({ v: 2, where: 'in,jp' }));
    mockApi.mockImplementation(async (path: string) => {
      if (path.startsWith('/jobs?')) return { jobs, count: jobs.length, sources: ['Adzuna'], countries: { in: 2, jp: 0 } } as never;
      throw new Error(`unmocked ${path}`);
    });
    wrap(<JobsView />);
    await screen.findAllByText(/India \+1/);
    await search();
    expect(await screen.findByTestId('empty-countries')).toHaveTextContent('No jobs came back for 🇯🇵 Japan right now');
  });

  it('shows no empty-country note for All, or when every country returned jobs', async () => {
    mockApi.mockImplementation(async (path: string) => {
      if (path.startsWith('/jobs?')) return { jobs, count: jobs.length, sources: ['Adzuna'], countries: { in: 0, us: 2 } } as never;
      throw new Error(`unmocked ${path}`);
    });
    wrap(<JobsView />);
    await search();
    expect(screen.queryByTestId('empty-countries')).not.toBeInTheDocument();
  });

  it('caps the country picker at 5 countries', async () => {
    wrap(<JobsView />);
    fireEvent.click(screen.getByRole('button', { name: /All major markets/, expanded: false }));
    fireEvent.click(within(screen.getByTestId('filters')).getByRole('button', { name: /All major markets/ }));
    const dialog = screen.getByRole('dialog', { name: 'Location' });
    for (const name of ['India', 'Japan', 'Germany', 'Canada', 'Australia', 'Brazil']) {
      // Narrow the list first (keeps the test fast), then tick the country.
      fireEvent.change(within(dialog).getByLabelText('Search countries'), { target: { value: name } });
      fireEvent.click(within(dialog).getByRole('button', { name }));
    }
    expect(within(dialog).getByTestId('country-count')).toHaveTextContent('5/5 selected');
    expect(within(dialog).getByRole('button', { name: 'Brazil' })).toHaveAttribute('aria-pressed', 'false');
    expect(await screen.findByText('Up to 5 countries at a time')).toBeInTheDocument();
  });

  it('saves a search, marks new jobs on the next visit, and never syncs to the server', async () => {
    const { unmount } = wrap(<JobsView />);
    await search();
    fireEvent.click(screen.getByRole('button', { name: '☆ Save search' }));
    await screen.findByRole('button', { name: '⭐ Saved search' });
    const saved = stored('velora-job-searches');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ label: 'React · 🌐 All major markets', seenJobIds: ['j1', 'j2'] });
    expect(screen.getByText(/Alerts for new matches come from the searches saved in the phone app/)).toBeInTheDocument();
    expect(screen.getByTestId('result-count')).toHaveTextContent('no new since last visit');

    // Next visit: a new posting has appeared; opening the saved search flags it.
    unmount();
    jobs = [job('j3', 'React Lead'), ...jobs];
    wrap(<JobsView />);
    fireEvent.click(await screen.findByRole('button', { name: '⭐ React · 🌐 All major markets' }));
    await screen.findByText('React Lead');
    expect(screen.getByTestId('result-count')).toHaveTextContent('3 jobs · 1 new since last visit');
    const lead = screen.getByText('React Lead').closest('article')!;
    expect(within(lead).getByText('NEW')).toBeInTheDocument();
    expect(within(screen.getByText('React Developer').closest('article')!).queryByText('NEW')).not.toBeInTheDocument();
    await waitFor(() => expect(stored('velora-job-searches')[0].seenJobIds).toEqual(['j3', 'j1', 'j2']));

    expect(mockApi.mock.calls.every(c => !String(c[0]).includes('/jobs/searches'))).toBe(true);
  });

  it('runs a ?q= deep link straight away across all markets', async () => {
    wrap(<JobsView initialQuery="Google" />);
    await screen.findByText('React Developer');
    expect(lastPath()).toBe('/jobs?what=Google&country=all&sortByDate=true');
    expect(screen.getByLabelText('Role or keyword')).toHaveValue('Google');
  });

  it('loads more pages for country searches', async () => {
    localStorage.setItem('velora-jobs-filters', JSON.stringify({ where: 'in' }));
    wrap(<JobsView />);
    await screen.findByText(/India/);
    await search();
    jobs = [job('j9', 'Page Two Job')];
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('Page Two Job');
    expect(lastPath()).toBe('/jobs?what=React&country=in&sortByDate=true&page=2');
  });
});
