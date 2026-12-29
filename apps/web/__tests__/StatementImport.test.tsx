/**
 * Tests for the web Import page's bank-statement flow (PDF/photo) and the
 * Takeout mode. Clerk is mocked; global fetch is mocked so the real
 * apiUpload/apiFetch helpers run and we can inspect what they send.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/context/ToastContext';
import ImportView from '@/app/import/ImportView';
import type { ParsedRow, SkippedRow } from '@/app/import/statementTypes';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));

type Handler = (init: RequestInit) => { status?: number; body: unknown };
const fetchMock = jest.fn();
let qc: QueryClient;

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, statusText: 'x', json: async () => body };
}

// Route fetch calls by "METHOD /path".
function route(routes: Record<string, Handler | unknown>) {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const key = `${init.method ?? 'GET'} ${path}`;
    if (!(key in routes)) throw new Error(`unmocked ${key}`);
    const v = routes[key];
    if (typeof v === 'function') {
      const r = (v as Handler)(init);
      return jsonResponse(r.body, r.status ?? 200);
    }
    return jsonResponse(v);
  });
}

const calls = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([u, i]) => (i?.method ?? 'GET') === method && new URL(u).pathname === path);

function wrap(ui: ReactNode) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

const ROWS: ParsedRow[] = [
  { date: '2026-06-14', merchant: 'Swiggy', amount: 250, type: 'DEBIT', categoryId: 'food', upiRef: 'R1', balance: 900 },
  { date: '2026-06-15', merchant: 'Salary', amount: 50000, type: 'CREDIT' },
  { date: '2026-06-16', merchant: 'Wrong row', amount: 10, type: 'DEBIT' },
];
const CATS = [
  { id: 'food', name: 'Food', icon: '🍔' },
  { id: 'shop', name: 'Shopping', icon: '🛍️' },
];
const BANKS = [{ id: 'b1', name: 'IOB', color: '#6366f1' }, { id: 'b2', name: 'TMB', color: 'teal' }];

const pdf = (name = 'statement.pdf', type = 'application/pdf') => new File(['%PDF-1.4'], name, { type });
const choose = (f: File) => fireEvent.change(screen.getByTestId('statement-input'), { target: { files: [f] } });

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('Import page modes', () => {
  it('defaults to Bank statement and switches to Takeout (TakeoutUploader still renders)', () => {
    wrap(<ImportView />);
    expect(screen.getByText('Pick a statement PDF or photo')).toBeInTheDocument();
    expect(screen.getByText(/no AI/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '📦 Google Pay (Takeout)' }));
    expect(screen.getByText('How to get your Takeout file')).toBeInTheDocument();
    expect(screen.getByText('Drag & drop your Takeout JSON file here')).toBeInTheDocument();
    expect(screen.queryByTestId('statement-input')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '🏦 Bank statement' }));
    expect(screen.getByTestId('statement-input')).toBeInTheDocument();
  });
});

describe('Bank statement import', () => {
  it('rejects a file that is not a PDF or image', () => {
    wrap(<ImportView />);
    choose(new File(['a,b'], 'statement.csv', { type: 'text/csv' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Upload a PDF or a photo');
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('statement-input')).toBeInTheDocument();
  });

  it('rejects a file over 15MB', () => {
    wrap(<ImportView />);
    const big = pdf();
    Object.defineProperty(big, 'size', { value: 16 * 1024 * 1024 });
    choose(big);
    expect(screen.getByRole('alert')).toHaveTextContent('Maximum size is 15MB');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads multipart with the token and shows the review', async () => {
    route({ 'POST /import/statement/parse': { transactions: ROWS, count: 3 }, 'GET /transactions/categories': CATS, 'GET /banks': BANKS });
    wrap(<ImportView />);
    choose(pdf());

    expect(await screen.findByText('Review 3 transactions')).toBeInTheDocument();
    const [, init] = calls('POST', '/import/statement/parse')[0];
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
    const fd = init.body as FormData;
    expect((fd.get('file') as File).name).toBe('statement.pdf');
    expect(fd.get('password')).toBeNull();
    expect(screen.getAllByTestId('review-row')).toHaveLength(3);
  });

  it('asks for the password when the PDF is locked and retries with it', async () => {
    let n = 0;
    route({
      'POST /import/statement/parse': (init: RequestInit) => {
        n++;
        const pw = (init.body as FormData).get('password');
        if (!pw) return { status: 422, body: { statusCode: 422, needsPassword: true, code: 'PASSWORD_REQUIRED', message: 'This statement is password-protected.' } };
        if (pw === 'wrong') return { status: 422, body: { statusCode: 422, needsPassword: true, code: 'PASSWORD_INCORRECT', message: 'That password didn’t unlock the PDF.' } };
        return { body: { transactions: ROWS, count: 3 } };
      },
      'GET /transactions/categories': CATS,
      'GET /banks': BANKS,
    });
    wrap(<ImportView />);
    choose(pdf('locked.pdf'));

    const dialog = await screen.findByRole('dialog', { name: /Password-protected PDF/ });
    expect(within(dialog).getByText(/“locked.pdf” is locked/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Statement password'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('That password didn’t unlock the PDF.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Statement password'), { target: { value: ' ABCDE1234F ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('Review 3 transactions')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(n).toBe(3);
    const last = calls('POST', '/import/statement/parse')[2][1].body as FormData;
    expect(last.get('password')).toBe('ABCDE1234F');
    expect((last.get('file') as File).name).toBe('locked.pdf');
  });

  it('shows a server parse error', async () => {
    route({ 'POST /import/statement/parse': () => ({ status: 400, body: { message: "Couldn't find any transactions in the file." } }) });
    wrap(<ImportView />);
    choose(new File(['img'], 'photo.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't find any transactions");
  });

  it('commits the reviewed rows (exclude, type, category, bank) and shows the summary', async () => {
    let commitBody: Record<string, unknown> | null = null;
    route({
      'POST /import/statement/parse': { transactions: ROWS, count: 3 },
      'GET /transactions/categories': CATS,
      'GET /banks': BANKS,
      'POST /import/statement/commit': (init: RequestInit) => {
        commitBody = JSON.parse(init.body as string);
        return { body: { message: 'Imported 2 transactions.', imported: 2, skipped: 0, failed: 0, total: 2, skippedRows: [] } };
      },
    });
    wrap(<ImportView />);
    const spy = jest.spyOn(qc, 'invalidateQueries');
    choose(pdf());
    await screen.findByText('Review 3 transactions');

    // Exclude the wrong row.
    fireEvent.click(screen.getByLabelText('Include Wrong row'));
    // Flip Swiggy to income.
    fireEvent.click(screen.getByRole('button', { name: 'Switch Swiggy to income' }));
    // Set Salary's category.
    const salary = screen.getAllByTestId('review-row')[1];
    fireEvent.click(within(salary).getByRole('button', { name: /Uncategorized/ }));
    fireEvent.click(await within(salary).findByRole('button', { name: '🛍️ Shopping' }));
    // Pick a bank chip.
    fireEvent.click(await screen.findByRole('button', { name: 'TMB' }));
    expect(screen.getByRole('button', { name: 'TMB' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    expect(await screen.findByText('Import complete')).toBeInTheDocument();

    expect(commitBody).toEqual({
      transactions: [
        { date: '2026-06-14', merchant: 'Swiggy', amount: 250, type: 'CREDIT', categoryId: 'food', upiRef: 'R1' },
        { date: '2026-06-15', merchant: 'Salary', amount: 50000, type: 'CREDIT', categoryId: 'shop' },
      ],
      bankId: 'b2',
    });
    expect(screen.getByText('Imported 2 transactions.')).toBeInTheDocument();
    expect(await screen.findByText('Imported 2 transactions')).toBeInTheDocument(); // toast
    const keys = spy.mock.calls.map(c => (c[0] as { queryKey: string[] }).queryKey[0]);
    expect(keys).toEqual(expect.arrayContaining(['transactions', 'dashboard', 'banks']));
  });

  it('can add a new bank inline from the chips', async () => {
    let banks = [...BANKS];
    route({
      'POST /import/statement/parse': { transactions: ROWS, count: 3 },
      'GET /transactions/categories': CATS,
      'GET /banks': () => ({ body: banks }),
      'POST /banks': (init: RequestInit) => {
        const b = { id: 'b3', ...JSON.parse(init.body as string) };
        banks = [...banks, b];
        return { body: b };
      },
    });
    wrap(<ImportView />);
    choose(pdf());
    await screen.findByText('Review 3 transactions');
    fireEvent.click(screen.getByRole('button', { name: '＋ New' }));
    fireEvent.change(screen.getByLabelText('Bank name'), { target: { value: 'SBI' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add bank' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'SBI' })).toHaveAttribute('aria-pressed', 'true'));
    expect(JSON.parse(calls('POST', '/banks')[0][1].body)).toEqual({ name: 'SBI', color: '#6366f1' });
  });

  it('lists rows that were not imported and adds ticked ones with force', async () => {
    const skippedRows: SkippedRow[] = [
      {
        transaction: { date: '2026-06-14', merchant: 'Swiggy', amount: 250, type: 'DEBIT', categoryId: 'food', upiRef: 'R1' },
        reason: 'same-ref',
        existing: { id: 't9', merchant: 'Swiggy UPI', amount: 250, date: '2026-06-14T00:00:00.000Z', type: 'DEBIT', source: 'SMS' },
      },
      {
        transaction: { date: '2026-06-15', merchant: 'Salary', amount: 50000, type: 'CREDIT' },
        reason: 'repeat-in-file',
        existing: null,
      },
    ];
    const commits: Record<string, unknown>[] = [];
    route({
      'POST /import/statement/parse': { transactions: ROWS.slice(0, 2), count: 2 },
      'GET /transactions/categories': CATS,
      'GET /banks': BANKS,
      'POST /import/statement/commit': (init: RequestInit) => {
        const body = JSON.parse(init.body as string);
        commits.push(body);
        return body.force
          ? { body: { message: 'Imported 1 transaction.', imported: 1, skipped: 0, failed: 0, total: 1, skippedRows: [] } }
          : { body: { message: 'Imported 0 transactions.', imported: 0, skipped: 2, failed: 0, total: 2, skippedRows } };
      },
    });
    wrap(<ImportView />);
    choose(pdf());
    await screen.findByText('Review 2 transactions');
    fireEvent.click(await screen.findByRole('button', { name: 'IOB' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 transactions' }));

    expect(await screen.findByText('Not imported (2)')).toBeInTheDocument();
    expect(screen.getByText(/Same reference no\. as "Swiggy UPI".*from SMS/)).toBeInTheDocument();
    expect(screen.getByText(/Appears more than once in this statement/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tick rows to add them' })).toBeDisabled();

    fireEvent.click(screen.getByLabelText('Add Swiggy anyway'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 selected anyway' }));

    await waitFor(() => expect(screen.getByText('Not imported (1)')).toBeInTheDocument());
    expect(commits[1]).toEqual({ transactions: [skippedRows[0].transaction], bankId: 'b1', force: true });
    expect(await screen.findByText('Added 1 transaction')).toBeInTheDocument();
    // Summary updated: 1 imported, 1 still skipped.
    const imported = screen.getByText('Imported').previousSibling;
    expect(imported).toHaveTextContent('1');
  });

  it('keeps the review open with an error when the commit fails', async () => {
    route({
      'POST /import/statement/parse': { transactions: ROWS, count: 3 },
      'GET /transactions/categories': CATS,
      'GET /banks': BANKS,
      'POST /import/statement/commit': () => ({ status: 500, body: { message: 'Server error' } }),
    });
    wrap(<ImportView />);
    choose(pdf());
    await screen.findByText('Review 3 transactions');
    fireEvent.click(screen.getByRole('button', { name: 'Import 3 transactions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save without a bank' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Server error');
    expect(screen.getByText('Review 3 transactions')).toBeInTheDocument();
  });
  it('asks "Which bank?" when importing with no bank picked — pick one, or save without', async () => {
    route({
      'POST /import/statement/parse': { transactions: ROWS, count: 3 },
      'GET /transactions/categories': CATS,
      'GET /banks': BANKS,
      'POST /import/statement/commit': { imported: 3, skipped: 0, duplicates: 0 },
    });
    wrap(<ImportView />);
    choose(pdf());
    await screen.findByText('Review 3 transactions');
    fireEvent.click(screen.getByRole('button', { name: 'Import 3 transactions' }));
    const ask = await screen.findByRole('dialog', { name: '🏦 Which bank?' });
    expect(ask).toHaveTextContent('You haven’t picked a bank for these 3 transactions');
    expect(calls('POST', '/import/statement/commit')).toHaveLength(0); // nothing saved yet

    // Go back keeps the review, still unsaved.
    fireEvent.click(within(ask).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls('POST', '/import/statement/commit')).toHaveLength(0);

    // Ask again and pick TMB → saved with it.
    fireEvent.click(screen.getByRole('button', { name: 'Import 3 transactions' }));
    const ask2 = await screen.findByRole('dialog', { name: '🏦 Which bank?' });
    fireEvent.click(within(ask2).getByRole('button', { name: 'TMB' }));
    await waitFor(() => expect(calls('POST', '/import/statement/commit')).toHaveLength(1));
    expect(JSON.parse(calls('POST', '/import/statement/commit')[0][1].body).bankId).toBe('b2');
  });
});
