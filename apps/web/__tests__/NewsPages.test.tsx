/**
 * Tests for the web News, article reader, Saved and Watchlist pages (ported
 * from the phone). Real React Query; Clerk and apiFetch are mocked and routed
 * by URL. Saved items live in localStorage, cleared between tests.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import NewsView, { matchesNewsQuery } from '@/app/news/NewsView';
import ReaderView from '@/app/news/read/ReaderView';
import SavedView from '@/app/saved/SavedView';
import WatchlistView from '@/app/watchlist/WatchlistView';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;

function route(routes: Record<string, unknown>) {
  mockApi.mockImplementation(async (path: string) => {
    const key = Object.keys(routes).find(k => path.startsWith(k));
    if (!key) throw new Error(`unmocked GET ${path}`);
    const v = routes[key];
    if (v instanceof Error) throw v;
    return v as never;
  });
}

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

const item = (id: string, title: string, extra: Partial<{ summary: string; source: string; category: 'markets' | 'tech' | 'science' }> = {}) => ({
  id: `https://ex.com/${id}`, title, summary: extra.summary ?? '', link: `https://ex.com/${id}`,
  source: extra.source ?? 'Mint', category: extra.category ?? 'markets', published: Date.now() - 3_600_000,
});

const TOP = [item('a', 'Markets rally on rate cut'), item('b', 'New phone launched', { category: 'tech', source: 'The Verge' })];
const TECH = [item('t1', 'Chip makers expand', { category: 'tech', source: 'TechCrunch' })];
const POOL = [
  item('p1', 'Reliance results beat estimates', { summary: 'Quarterly profit up' }),
  item('p2', 'Reliance shares fall', { summary: 'Weak outlook' }),
  item('p3', 'Infosys results', { summary: 'Steady growth' }),
];

beforeEach(() => {
  mockApi.mockReset();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const feedCalls = () => mockApi.mock.calls.map(([p]) => p).filter(p => p.startsWith('/news/feed'));

// ─── News ───────────────────────────────────────────────────────────────────

describe('News', () => {
  it('loads Top, then asks for the chosen category', async () => {
    route({ '/news/feed?category=top': TOP, '/news/feed?category=tech': TECH });
    wrap(<NewsView />);
    expect(await screen.findByText('Markets rally on rate cut')).toBeInTheDocument();
    expect(feedCalls()).toEqual(['/news/feed?category=top']);

    fireEvent.click(screen.getByRole('button', { name: '💻 Tech' }));
    expect(await screen.findByText('Chip makers expand')).toBeInTheDocument();
    expect(feedCalls()).toContain('/news/feed?category=tech');
    expect(screen.queryByText('Markets rally on rate cut')).not.toBeInTheDocument();
  });

  it('search filters the wide pool, needing every word', async () => {
    route({ '/news/feed?category=top': TOP, '/news/feed?category=all': POOL });
    wrap(<NewsView />);
    await screen.findByText('Markets rally on rate cut');

    fireEvent.change(screen.getByLabelText('Search news'), { target: { value: 'reliance results' } });
    expect(await screen.findByText('Reliance results beat estimates')).toBeInTheDocument();
    expect(screen.queryByText('Reliance shares fall')).not.toBeInTheDocument();
    expect(screen.queryByText('Infosys results')).not.toBeInTheDocument();
    expect(feedCalls()).toContain('/news/feed?category=all');
    expect(window.location.search).toBe('?q=reliance%20results');

    fireEvent.change(screen.getByLabelText('Search news'), { target: { value: 'nothing here' } });
    expect(await screen.findByText(/No stories match/)).toBeInTheDocument();
  });

  it('starts with the ?q= search when given one', async () => {
    route({ '/news/feed?category=all': POOL });
    wrap(<NewsView initialQuery="infosys" />);
    expect(await screen.findByText('Infosys results')).toBeInTheDocument();
    expect(feedCalls()).toEqual(['/news/feed?category=all']);
  });

  it('matchesNewsQuery checks title, summary and source', () => {
    const s = { title: 'Rate cut', summary: 'RBI moves', source: 'Mint' };
    expect(matchesNewsQuery(s, 'rbi mint')).toBe(true);
    expect(matchesNewsQuery(s, 'rbi verge')).toBe(false);
    expect(matchesNewsQuery(s, '  ')).toBe(true);
  });

  it('☆ saves a story to this browser and ★ removes it', async () => {
    route({ '/news/feed?category=top': TOP });
    wrap(<NewsView />);
    await screen.findByText('Markets rally on rate cut');
    const card = screen.getByText('Markets rally on rate cut').closest('li')!;

    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('velora-saved-articles') ?? '[]');
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ id: 'https://ex.com/a', title: 'Markets rally on rate cut', source: 'Mint' });
    });
    expect(await within(card).findByRole('button', { name: 'Remove from saved' })).toHaveTextContent('★');

    fireEvent.click(within(card).getByRole('button', { name: 'Remove from saved' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('velora-saved-articles')!)).toHaveLength(0));
  });

  it('links each story to the reader and the original', async () => {
    route({ '/news/feed?category=top': TOP });
    wrap(<NewsView />);
    const title = await screen.findByText('Markets rally on rate cut');
    const href = title.closest('a')!.getAttribute('href')!;
    expect(href.startsWith('/news/read?')).toBe(true);
    const qs = new URLSearchParams(href.split('?')[1]);
    expect(qs.get('url')).toBe('https://ex.com/a');
    expect(qs.get('from')).toBe('news');
    const original = within(title.closest('li')!).getByText('Open original ↗');
    expect(original).toHaveAttribute('href', 'https://ex.com/a');
    expect(original).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows an error with Try again', async () => {
    route({ '/news/feed?category=top': new Error('down') });
    wrap(<NewsView />);
    expect(await screen.findByText('Couldn’t load the news right now.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

// ─── Reader ─────────────────────────────────────────────────────────────────

const ARTICLE = {
  url: 'https://ex.com/a', title: 'Markets rally on rate cut', byline: 'By A Writer', siteName: 'Mint',
  published: '2026-12-01T10:00:00Z', image: null, wordCount: 600, partial: false,
  blocks: [
    { type: 'p', text: 'First paragraph <b>not bold</b>' },
    { type: 'h', text: 'A heading' },
    { type: 'li', text: 'A point' },
    { type: 'quote', text: 'A quote' },
  ],
};

describe('Reader', () => {
  it('shows the article blocks as plain text, with reading time', async () => {
    route({ '/news/article': ARTICLE });
    const { container } = wrap(<ReaderView url="https://ex.com/a" title="Markets rally" source="Mint" from="saved" />);
    expect(await screen.findByText('First paragraph <b>not bold</b>')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull(); // never parsed as HTML
    expect(screen.getByRole('heading', { name: 'A heading' })).toBeInTheDocument();
    expect(screen.getByText(/3 min read/)).toBeInTheDocument();
    expect(screen.getByText('By A Writer')).toBeInTheDocument();
    expect(mockApi.mock.calls[0][0]).toBe(`/news/article?url=${encodeURIComponent('https://ex.com/a')}`);
    expect(screen.getByText('‹ Back to Saved')).toHaveAttribute('href', '/saved?tab=articles');
    expect(screen.getByText('Open original ↗')).toHaveAttribute('href', 'https://ex.com/a');
  });

  it('falls back to the summary and the original link when the site refuses', async () => {
    route({ '/news/article': new Error('Forbidden') });
    wrap(<ReaderView url="https://ex.com/a" title="Markets rally" source="Mint" summary="Short summary here" />);
    expect(await screen.findByText('Couldn’t load this article here.', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('Short summary here')).toBeInTheDocument();
    expect(screen.getByText('Read on Mint ↗')).toHaveAttribute('href', 'https://ex.com/a');
    expect(screen.getByText('‹ Back to News')).toHaveAttribute('href', '/news');
  });

  it('saves the article from the reader', async () => {
    route({ '/news/article': ARTICLE });
    wrap(<ReaderView url="https://ex.com/a" title="Markets rally" source="Mint" />);
    await screen.findByText('First paragraph <b>not bold</b>');
    fireEvent.click(screen.getByRole('button', { name: '☆ Save' }));
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('velora-saved-articles') ?? '[]');
      expect(stored[0]).toMatchObject({ id: 'https://ex.com/a', link: 'https://ex.com/a' });
    });
  });

  it('refuses links that are not http(s)', () => {
    wrap(<ReaderView url="javascript:alert(1)" />);
    expect(screen.getByText('This article link is missing or not valid.')).toBeInTheDocument();
    expect(mockApi).not.toHaveBeenCalled();
  });
});

// ─── Watchlist ──────────────────────────────────────────────────────────────

describe('Watchlist', () => {
  it('lists the phone’s terms with News and Jobs links, and no editing', async () => {
    route({ '/watchlist': [{ clientId: 'c1', term: 'Tata Motors' }, { clientId: 'c2', term: 'EV' }] });
    wrap(<WatchlistView />);
    const row = (await screen.findByText('👀 Tata Motors')).closest('li')!;
    expect(within(row).getByText('📰 News')).toHaveAttribute('href', '/news?q=Tata%20Motors');
    expect(within(row).getByText('💼 Jobs')).toHaveAttribute('href', '/jobs?q=Tata%20Motors');
    expect(screen.getByText('👀 EV')).toBeInTheDocument();
    expect(screen.getByText(/Add or remove terms in the phone app/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove|delete|watch$|✕/i })).not.toBeInTheDocument();
    expect(mockApi.mock.calls.every(([, , init]) => !init?.method || init.method === 'GET')).toBe(true);
  });

  it('explains how to add terms when empty', async () => {
    route({ '/watchlist': [] });
    wrap(<WatchlistView />);
    expect(await screen.findByText('Nothing watched yet')).toBeInTheDocument();
    expect(screen.getByText(/go to More → Watchlist/)).toBeInTheDocument();
  });
});

// ─── Saved ──────────────────────────────────────────────────────────────────

const savedArticle = {
  id: 'https://ex.com/a', title: 'Saved story', summary: 'Kept for later', link: 'https://ex.com/a',
  source: 'Mint', published: null, savedAt: 1,
};
const savedJob = {
  id: 'j1', title: 'Frontend Developer', company: 'Acme', location: 'Remote', remote: true, salary: '₹20L',
  type: null, source: 'Adzuna', url: 'https://jobs.ex.com/1', description: null, postedAt: null, savedAt: 1,
};
const tracked = {
  id: 'j2', title: 'Backend Engineer', company: 'Beta', location: 'Chennai', url: 'https://jobs.ex.com/2',
  source: 'Jooble', salary: null, stage: 'applied', updatedAt: Date.now(),
};

describe('Saved', () => {
  beforeEach(() => {
    localStorage.setItem('velora-saved-articles', JSON.stringify([savedArticle]));
    localStorage.setItem('velora-saved-jobs', JSON.stringify([savedJob]));
    localStorage.setItem('velora-job-tracker', JSON.stringify([tracked]));
  });

  it('removes a saved article and Undo brings it back', async () => {
    wrap(<SavedView initialTab="articles" />);
    const title = await screen.findByText('Saved story');
    expect(title.closest('a')!.getAttribute('href')).toContain('from=saved');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Saved story' }));
    await waitFor(() => expect(screen.queryByText('Saved story')).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem('velora-saved-articles')!)).toHaveLength(0);

    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Saved story')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('velora-saved-articles')!)).toEqual([savedArticle]);
  });

  it('shows saved jobs with an apply link, and removes with Undo', async () => {
    wrap(<SavedView />);
    expect(await screen.findByText('Frontend Developer')).toBeInTheDocument();
    expect(screen.getByText('Apply on Adzuna ↗')).toHaveAttribute('href', 'https://jobs.ex.com/1');
    expect(screen.getByText(/kept in this browser|Saved in this browser only/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Frontend Developer' }));
    expect(await screen.findByText(/No saved jobs yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Frontend Developer')).toBeInTheDocument();
  });

  it('moves a tracked application between stages', async () => {
    wrap(<SavedView initialTab="applied" />);
    expect(await screen.findByText(/Backend Engineer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Interviewing' }));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('velora-job-tracker')!)[0].stage).toBe('interviewing'));
    expect(screen.getByRole('button', { name: 'Interviewing' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shares with the copy-link fallback when there is no share sheet', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    wrap(<SavedView initialTab="articles" />);
    await screen.findByText('Saved story');
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://ex.com/a'));
    expect(await screen.findByText('Link copied')).toBeInTheDocument();
  });
});
