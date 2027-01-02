/**
 * Notes: delete with Undo (the server delete waits for the Undo window) and
 * the editor asking before it throws away unsaved changes.
 * Only Clerk, the network (apiFetch) and the heavy editor widgets are mocked.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import { apiFetch } from '@/lib/api';
import NotesManager from '@/app/notes/NotesManager';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));
jest.mock('@/lib/api', () => ({ apiFetch: jest.fn() }));
jest.mock('react-datepicker', () => ({ __esModule: true, default: () => null }));
jest.mock('react-markdown', () => ({ __esModule: true, default: ({ children }: { children: string }) => <div>{children}</div> }));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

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
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

const callsTo = (method: string, path: string) =>
  mockApi.mock.calls.filter(([p, , init]) => (init?.method ?? 'GET') === method && p === path);

const groceries = {
  id: 'n1', title: 'Groceries', content: 'Milk, eggs', color: 'white', isPinned: false, isArchived: false,
  isLocked: false, tags: [], reminderAt: null, reminderSent: false, images: [],
  createdAt: '2027-01-01T10:00:00Z', updatedAt: '2027-01-01T10:00:00Z',
};

const routes = (extra: Routes = {}): Routes => ({
  '/notes/tags': [],
  '/notes/reminders/due': [],
  '/notes': [groceries],
  ...extra,
});

beforeEach(() => mockApi.mockReset());
afterEach(() => { jest.useRealTimers(); });

// The page opens with a blank "new note" editor; an untouched one closes at once.
async function closeStarterEditor() {
  const dlg = await screen.findByRole('dialog', { name: 'New note' });
  fireEvent.click(within(dlg).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog', { name: 'New note' })).not.toBeInTheDocument();
}

async function openGroceries() {
  fireEvent.click(await screen.findByRole('button', { name: /Note: Groceries/ }));
  return screen.getByRole('dialog', { name: 'Edit note' });
}

describe('Notes delete with Undo', () => {
  it('hides the note at once and only deletes it on the server after the Undo window', async () => {
    jest.useFakeTimers();
    route(routes({ 'DELETE /notes/n1': {} }));
    wrap(<NotesManager />);
    await closeStarterEditor();
    const dlg = await openGroceries();
    fireEvent.click(within(dlg).getByRole('button', { name: /Delete/ }));

    expect(screen.queryByRole('dialog', { name: 'Edit note' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Note: Groceries/ })).not.toBeInTheDocument();
    expect(screen.getByText('Deleted “Groceries”')).toBeInTheDocument();
    expect(callsTo('DELETE', '/notes/n1')).toHaveLength(0);

    await act(async () => { jest.advanceTimersByTime(6000); });
    await waitFor(() => expect(callsTo('DELETE', '/notes/n1')).toHaveLength(1));
  });

  it('Undo brings the note back and nothing is deleted', async () => {
    jest.useFakeTimers();
    route(routes({ 'DELETE /notes/n1': {} }));
    wrap(<NotesManager />);
    await closeStarterEditor();
    const dlg = await openGroceries();
    fireEvent.click(within(dlg).getByRole('button', { name: /Delete/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /Note: Groceries/ })).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(20000); });
    expect(callsTo('DELETE', '/notes/n1')).toHaveLength(0);
  });

  it('a failed delete shows an error and the note comes back', async () => {
    route(routes({ 'DELETE /notes/n1': () => { throw new Error('offline'); } }));
    wrap(<NotesManager />);
    await closeStarterEditor();
    const dlg = await openGroceries();
    jest.useFakeTimers();
    fireEvent.click(within(dlg).getByRole('button', { name: /Delete/ }));
    await act(async () => { jest.advanceTimersByTime(6000); });
    jest.useRealTimers();
    expect(await screen.findByText('Couldn’t delete “Groceries”: offline')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Note: Groceries/ })).toBeInTheDocument();
  });
});

describe('Notes editor discard prompt', () => {
  it('asks before closing with unsaved changes; Keep editing keeps them, Discard closes without saving', async () => {
    route(routes());
    wrap(<NotesManager />);
    await closeStarterEditor();
    const dlg = await openGroceries();
    fireEvent.change(within(dlg).getByLabelText('Title'), { target: { value: 'Groceries + fruit' } });

    fireEvent.click(within(dlg).getByRole('button', { name: 'Close' }));
    const ask = within(dlg).getByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(within(dlg).getByLabelText('Title')).toHaveValue('Groceries + fruit');

    // Cancel and Escape ask too.
    fireEvent.click(within(dlg).getByRole('button', { name: 'Cancel' }));
    expect(within(dlg).getByRole('alertdialog', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog', { name: 'Edit note' })).not.toBeInTheDocument();
    expect(mockApi.mock.calls.filter(([, , i]) => i?.method === 'PATCH')).toHaveLength(0);
  });

  it('Escape with unsaved changes asks too; an unchanged note closes straight away', async () => {
    route(routes());
    wrap(<NotesManager />);
    await closeStarterEditor();
    let dlg = await openGroceries();
    fireEvent.change(within(dlg).getByLabelText('Note'), { target: { value: 'Milk, eggs, bread' } });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(within(dlg).getByRole('alertdialog', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole('button', { name: 'Discard' }));

    dlg = await openGroceries();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Edit note' })).not.toBeInTheDocument();
  });
});
