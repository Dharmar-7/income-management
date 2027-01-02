/**
 * Tests for the web Life pages ported from mobile: Habits (+ dashboard card),
 * Calendar (+ occasions strip), Documents and the Guide. Real React Query;
 * Clerk and apiFetch are mocked and routed by URL.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import { isoAddDays, localToday } from '@/lib/habits';
import HabitsManager from '@/app/habits/HabitsManager';
import HabitsTodayCard from '@/components/HabitsTodayCard';
import CalendarManager from '@/app/calendar/CalendarManager';
import OccasionsStrip from '@/components/OccasionsStrip';
import DocumentsManager from '@/app/documents/DocumentsManager';
import GuideView from '@/app/guide/GuideView';
import { WEB_CHANGELOG } from '@/lib/webGuide';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));

const mockApi = apiFetch as jest.MockedFunction<typeof apiFetch>;
type Routes = Record<string, unknown | ((init?: RequestInit) => unknown)>;

function route(routes: Routes) {
  mockApi.mockImplementation(async (path: string, _t: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = Object.keys(routes).find(k => {
      const [m, p] = k.includes(' ') ? k.split(' ') : ['GET', k];
      return m === method && path.startsWith(p);
    });
    if (!key) throw new Error(`unmocked ${method} ${path}`);
    const v = routes[key];
    return (typeof v === 'function' ? (v as (i?: RequestInit) => unknown)(init) : v) as never;
  });
}

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}

const bodyOf = (method: string, path: string, n = 0) =>
  JSON.parse(String(mockApi.mock.calls.filter(([p, , i]) => (i?.method ?? 'GET') === method && p === path)[n]?.[2]?.body));

beforeEach(() => mockApi.mockReset());

// ─── Habits ─────────────────────────────────────────────────────────────────

const today = localToday();
// A Mon-start week containing today.
const monday = isoAddDays(today, -((new Date(today + 'T00:00:00').getDay() + 6) % 7));
const days = Array.from({ length: 7 }, (_, i) => isoAddDays(monday, i));
const allDays = [0, 1, 2, 3, 4, 5, 6];

function habit(id: string, name: string, todayStatus: 'DONE' | 'PARTIAL' | null = null) {
  return {
    id, name, icon: '📖', color: 'green', weeklyTarget: 5, scheduleDays: allDays, note: null,
    week: days.map(d => ({ day: d, status: d === today ? todayStatus : null })),
    weekPercent: 40, weeklyDone: 2, currentStreak: 4, longestStreak: 9, today: todayStatus,
  };
}
const board = (habits: ReturnType<typeof habit>[]) => ({
  weekStart: monday, days, todayIso: today, habits, dailyScore: 50, dailyDone: 1, dailyDue: 2,
});

describe('Habits page', () => {
  it('shows the score, the board and streaks', async () => {
    route({ '/habits': board([habit('h1', 'Read'), habit('h2', 'Walk', 'DONE')]) });
    wrap(<HabitsManager />);
    expect(await screen.findByText('🟡 Showed up')).toBeInTheDocument();
    expect(screen.getByText('1/2 habits done today')).toBeInTheDocument();
    expect(screen.getAllByText('🔥 4')).toHaveLength(2);
    expect(screen.getByText('This week')).toBeInTheDocument();
  });

  it('ticks today’s box straight away and sends a TOGGLE for that day', async () => {
    // The save never finishes here, so a ✅ can only come from the instant update.
    route({ '/habits': board([habit('h1', 'Read')]), 'POST /habits/h1/checkin': () => new Promise(() => {}) });
    wrap(<HabitsManager />);
    const cell = await screen.findByLabelText(`Read on ${today}: not done`);
    fireEvent.click(cell);
    // Shown before the save finishes (React Query notifies on the next tick).
    await waitFor(() => expect(cell).toHaveTextContent('✅'));
    await waitFor(() => expect(bodyOf('POST', '/habits/h1/checkin')).toEqual({ day: today, status: 'TOGGLE' }));
  });

  it('locks future days', async () => {
    const tomorrow = isoAddDays(today, 1);
    route({ '/habits': board([habit('h1', 'Read')]) });
    wrap(<HabitsManager />);
    await screen.findByText('Read', { selector: 'span' });
    const future = screen.queryByLabelText(`Read on ${tomorrow}: not done`);
    if (future) expect(future).toBeDisabled(); // absent when today is Sunday (end of week)
  });

  it('offers starter habits when there are none', async () => {
    route({ '/habits/archived': [], '/habits': board([]), 'POST /habits/seed-defaults': {} });
    wrap(<HabitsManager />);
    fireEvent.click(await screen.findByText('✨ Add starter habits'));
    expect(await screen.findByText('Starter habits added')).toBeInTheDocument();
  });

  it('archives a habit from its edit dialog, with Undo, keeping its history', async () => {
    let archivedNow = false;
    route({
      'PATCH /habits/h1': (init?: RequestInit) => { archivedNow = JSON.parse(String(init!.body)).isArchived; return {}; },
      '/habits': () => board(archivedNow ? [habit('h2', 'Walk')] : [habit('h1', 'Read'), habit('h2', 'Walk')]),
    });
    wrap(<HabitsManager />);
    fireEvent.click((await screen.findAllByTitle('Edit habit'))[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Archive hides it and keeps its history. Delete removes it for good.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '🗄️ Archive' }));

    expect(await screen.findByText('Archived “Read” — its history is kept')).toBeInTheDocument();
    expect(bodyOf('PATCH', '/habits/h1')).toEqual({ isArchived: true });
    await waitFor(() => expect(screen.queryByTitle('Edit habit', { exact: true })).toBeInTheDocument());
    expect(screen.queryByText('Read')).not.toBeInTheDocument();
    // Nothing was deleted.
    expect(mockApi.mock.calls.some(([, , i]) => i?.method === 'DELETE')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(bodyOf('PATCH', '/habits/h1', 1)).toEqual({ isArchived: false }));
    expect(await screen.findAllByText('Read')).not.toHaveLength(0);
  });

  it('lists archived habits with their history, and restores one', async () => {
    let restored = false;
    route({
      '/habits/archived': () => (restored ? [] : [{
        id: 'h9', name: 'Old run', icon: '🏃', color: 'green', archivedAt: '2026-12-30T10:00:00Z', totalCheckins: 42, longestStreak: 11,
      }]),
      'PATCH /habits/h9': () => { restored = true; return {}; },
      '/habits': board([habit('h1', 'Read')]),
    });
    wrap(<HabitsManager />);
    const toggle = await screen.findByRole('button', { name: /Archived habits/ });
    // Not fetched until opened.
    expect(mockApi.mock.calls.some(([p]) => String(p).startsWith('/habits/archived'))).toBe(false);
    fireEvent.click(toggle);
    const row = await screen.findByTestId('archived-habit');
    expect(row).toHaveTextContent('Old run');
    expect(row).toHaveTextContent('42 check-ins · best 11 · archived 30 Dec 2026');
    fireEvent.click(within(row).getByRole('button', { name: 'Restore' }));
    expect(await screen.findByText('Restored “Old run”')).toBeInTheDocument();
    expect(bodyOf('PATCH', '/habits/h9')).toEqual({ isArchived: false });
    expect(await screen.findByText(/Nothing archived/)).toBeInTheDocument();
  });

  it('deleting an archived habit asks first and warns it is for good', async () => {
    route({
      '/habits/archived': [{ id: 'h9', name: 'Old run', icon: '🏃', color: 'green', archivedAt: '2026-12-30T10:00:00Z', totalCheckins: 3, longestStreak: 2 }],
      'DELETE /habits/h9': {},
      '/habits': board([habit('h1', 'Read')]),
    });
    wrap(<HabitsManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Archived habits/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Old run for good' }));
    expect(screen.getByText(/for good\? This cannot be undone/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockApi.mock.calls.some(([p, , i]) => p === '/habits/h9' && i?.method === 'DELETE')).toBe(true));
  });

  it('when every habit is archived, says so instead of offering starter habits', async () => {
    route({
      '/habits/archived': [{ id: 'h9', name: 'Old run', icon: '🏃', color: 'green', archivedAt: '2026-12-30T10:00:00Z', totalCheckins: 3, longestStreak: 2 }],
      '/habits': board([]),
    });
    wrap(<HabitsManager />);
    expect(await screen.findByText('All your habits are archived')).toBeInTheDocument();
    expect(screen.queryByText('✨ Add starter habits')).not.toBeInTheDocument();
  });

  it('creates a habit with the chosen days', async () => {
    route({ '/habits': board([habit('h1', 'Read')]), 'POST /habits': {} });
    wrap(<HabitsManager />);
    fireEvent.click(await screen.findByText('＋ Add habit'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. Read 20 pages'), { target: { value: 'Gym' } });
    fireEvent.click(within(dialog).getByText('Sun')); // untick Sunday
    fireEvent.click(within(dialog).getByText('Add habit', { selector: 'button[type="submit"]' }));
    expect(await screen.findByText('Added “Gym”')).toBeInTheDocument();
    expect(bodyOf('POST', '/habits')).toMatchObject({ name: 'Gym', scheduleDays: [1, 2, 3, 4, 5, 6], weeklyTarget: 7 });
  });
});

describe('Dashboard habits card', () => {
  it('ticks a habit as DONE and celebrates when it was the last one', async () => {
    route({ '/habits': board([habit('h1', 'Read'), habit('h2', 'Walk', 'DONE')]), 'POST /habits/h1/checkin': {} });
    wrap(<HabitsTodayCard />);
    expect(await screen.findByText('Read')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Read'));
    expect(await screen.findByText(/All habits done for today/)).toBeInTheDocument();
    expect(bodyOf('POST', '/habits/h1/checkin')).toEqual({ day: today, status: 'DONE' });
  });
});

// ─── Calendar ───────────────────────────────────────────────────────────────

const occ = (id: string, title: string, daysUntil: number, extra = {}) => ({
  id, title, type: 'BIRTHDAY', date: '1990-12-10', isSelf: false, personName: 'Amma', notifyDaysBefore: 1, note: null,
  icon: '🎂', nextOccurrence: new Date(Date.now() + daysUntil * 86400000).toISOString(), daysUntil, isToday: daysUntil === 0, turning: 36, ...extra,
});

describe('Calendar', () => {
  it('lists occasions soon and the next 60 days of dated items', async () => {
    route({
      '/calendar': [{ date: new Date().toISOString(), kind: 'bill', title: 'Rent', amount: 12000, icon: '🏠' }],
      '/events': [occ('e1', 'Amma’s birthday', 7)],
    });
    wrap(<CalendarManager />);
    expect(await screen.findByText('Rent')).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('₹12,000')).toBeInTheDocument();
    expect(screen.getByText(/in 7 days · turning 36 · Amma/)).toBeInTheDocument();
  });

  it('adds an occasion about yourself without a person name', async () => {
    route({ '/calendar': [], '/events': [], 'POST /events': {} });
    wrap(<CalendarManager />);
    fireEvent.click(await screen.findByText('＋ Occasion'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText(/Amma’s birthday/), { target: { value: 'My birthday' } });
    fireEvent.change(dialog.querySelector('input[type="date"]')!, { target: { value: '1995-06-15' } });
    fireEvent.click(within(dialog).getByLabelText(/This is about me/));
    fireEvent.click(within(dialog).getByText('Add'));
    expect(await screen.findByText('Added “My birthday”')).toBeInTheDocument();
    expect(bodyOf('POST', '/events')).toMatchObject({ title: 'My birthday', type: 'BIRTHDAY', date: '1995-06-15', isSelf: true, personName: null });
  });

  it('dashboard strip shows today’s occasion and countdowns', async () => {
    route({ '/events': [occ('e1', 'Diwali', 0, { isSelf: false, personName: null }), occ('e2', 'Ravi’s birthday', 12, { personName: null }), occ('e3', 'Far away', 90)] });
    wrap(<OccasionsStrip />);
    expect(await screen.findByText(/Today is Diwali!/)).toBeInTheDocument();
    expect(screen.getByText(/12d to Ravi’s birthday/)).toBeInTheDocument();
    expect(screen.queryByText(/Far away/)).not.toBeInTheDocument();
  });
});

// ─── Documents ──────────────────────────────────────────────────────────────

describe('Documents', () => {
  const soon = new Date(Date.now() + 10 * 86400000).toISOString();
  const docs = [
    { id: 'd1', name: 'Car insurance', category: 'Insurance', mimeType: 'application/pdf', size: 250000, note: null, expiresAt: soon, createdAt: '2026-11-01' },
    { id: 'd2', name: 'Aadhaar', category: 'ID', mimeType: 'image/jpeg', size: 90000, note: 'front side', expiresAt: null, createdAt: '2026-10-01' },
  ];

  it('groups by category and warns about expiring documents', async () => {
    route({ '/documents': docs });
    wrap(<DocumentsManager />);
    expect(await screen.findByText('Aadhaar')).toBeInTheDocument();
    expect(screen.getByText(/1 document expired or expiring within 30 days: Car insurance/)).toBeInTheDocument();
    expect(screen.getByText('PDF · 244 KB · added 1 Nov')).toBeInTheDocument();
  });

  it('rejects files over 10 MB before uploading', async () => {
    route({ '/documents': [] });
    wrap(<DocumentsManager />);
    fireEvent.click(await screen.findByText('＋ Add document'));
    const big = new File(['x'], 'scan.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [big] } });
    expect(screen.getByText(/Maximum size is 10 MB/)).toBeInTheDocument();
  });

  it('uploads a PDF as base64 with its name and category', async () => {
    route({ '/documents': [], 'POST /documents': {} });
    wrap(<DocumentsManager />);
    fireEvent.click(await screen.findByText('＋ Add document'));
    const pdf = new File(['%PDF-1.4'], 'policy.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [pdf] } });
    expect(screen.getByDisplayValue('policy')).toBeInTheDocument(); // name from filename
    fireEvent.click(screen.getByText('Insurance'));
    fireEvent.click(screen.getByText('Save document'));
    expect(await screen.findByText('Saved “policy”')).toBeInTheDocument();
    expect(bodyOf('POST', '/documents')).toMatchObject({
      name: 'policy', category: 'Insurance', mimeType: 'application/pdf', dataBase64: btoa('%PDF-1.4'),
    });
  });

  it('accepts any file type, guessing the type from the extension when the browser gives none', async () => {
    route({ '/documents': [], 'POST /documents': {} });
    wrap(<DocumentsManager />);
    fireEvent.click(await screen.findByText('＋ Add document'));
    expect(screen.getByLabelText('Choose file')).not.toHaveAttribute('accept');
    const docx = new File(['PK..'], 'Rent agreement.docx', { type: '' });
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [docx] } });
    expect(screen.getByText(/Rent agreement\.docx/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Save document'));
    expect(await screen.findByText('Saved “Rent agreement”')).toBeInTheDocument();
    expect(bodyOf('POST', '/documents')).toMatchObject({
      name: 'Rent agreement',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  });

  it('rejects an empty file', async () => {
    route({ '/documents': [] });
    wrap(<DocumentsManager />);
    fireEvent.click(await screen.findByText('＋ Add document'));
    const empty = new File([], 'blank.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [empty] } });
    expect(screen.getByText('That file is empty.')).toBeInTheDocument();
  });

  it('labels other file types and never opens unsafe ones in a new tab', async () => {
    const zip = { id: 'd3', name: 'Tax papers', category: 'Other', mimeType: 'application/zip', size: 4096, note: null, expiresAt: null, createdAt: '2026-11-02' };
    const html = { id: 'd4', name: 'Receipt page', category: 'Receipt', mimeType: 'text/html', size: 2048, note: null, expiresAt: null, createdAt: '2026-11-02' };
    route({
      '/documents/d4': { ...html, dataUri: 'data:text/html;base64,' + btoa('<script>alert(1)</script>') },
      '/documents': [zip, html],
    });
    const created: Blob[] = [];
    (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => { created.push(b); return 'blob:x'; };
    (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
    wrap(<DocumentsManager />);
    expect(await screen.findByText(/Archive · 4 KB/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Receipt page'));
    expect(await screen.findByText('Download')).toHaveAttribute('download', 'Receipt page.html');
    expect(screen.queryByText('Open in new tab')).not.toBeInTheDocument();
    expect(created[created.length - 1].type).toBe('application/octet-stream');
  });

  it('treats a padded SVG type as unsafe and copes with a comma in the stored type', async () => {
    const svg = { id: 'd5', name: 'Logo', category: 'Other', mimeType: 'image/svg+xml ', size: 100, note: null, expiresAt: null, createdAt: '2026-11-02' };
    route({
      '/documents/d5': { ...svg, dataBase64: btoa('<svg onload="alert(1)"/>'), dataUri: 'data:image/svg+xml ,x;base64,' + btoa('<svg/>') },
      '/documents': [svg],
    });
    const created: Blob[] = [];
    (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => { created.push(b); return 'blob:y'; };
    (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
    wrap(<DocumentsManager />);
    fireEvent.click(await screen.findByText('Logo'));
    expect(await screen.findByText('Download')).toBeInTheDocument();
    expect(screen.queryByText('Open in new tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Logo' })).not.toBeInTheDocument();
    expect(created[created.length - 1].type).toBe('application/octet-stream');
  });
});

// ─── Guide ──────────────────────────────────────────────────────────────────

describe('Guide', () => {
  beforeEach(() => localStorage.clear());

  it('badges entries newer than the last visit, then remembers the visit', () => {
    localStorage.setItem('velora-web-guide-seen', WEB_CHANGELOG[1].date);
    render(<GuideView />);
    expect(screen.getAllByText('NEW')).toHaveLength(1);
    expect(localStorage.getItem('velora-web-guide-seen')).toBe(WEB_CHANGELOG[0].date);
  });

  it('shows no badges on a first visit', () => {
    render(<GuideView />);
    expect(screen.queryByText('NEW')).not.toBeInTheDocument();
    expect(screen.getByText('Only in the phone app')).toBeInTheDocument();
  });
});
