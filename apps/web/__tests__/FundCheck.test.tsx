/**
 * Web Fund Check: search a fund → NAV history fills the scorecard; fees,
 * overlap and ETF tabs. The data layer (lib/fundData) is mocked.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fundHistory, searchFunds } from '@/lib/fundData';
import FundCheckView from '@/app/fund-check/FundCheckView';

jest.mock('@/lib/fundData', () => ({ searchFunds: jest.fn(), fundHistory: jest.fn() }));
const mockSearch = searchFunds as jest.MockedFunction<typeof searchFunds>;
const mockHistory = fundHistory as jest.MockedFunction<typeof fundHistory>;

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

// 6 years of daily NAVs growing 12% a year, newest first like the real API.
function rows() {
  const DAY = 86_400_000, end = Date.UTC(2026, 11, 31), n = Math.round(6 * 365.25);
  const p = (x: number) => String(x).padStart(2, '0');
  const out = [];
  for (let i = 0; i <= n; i++) {
    const d = new Date(end - i * DAY);
    out.push({ date: `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`, nav: (10 * Math.pow(1.12, (n - i) / 365.25)).toFixed(4) });
  }
  return out;
}

beforeEach(() => {
  mockSearch.mockReset();
  mockHistory.mockReset();
});

describe('Fund Check', () => {
  it('searches, picks a fund, shows its NAV history and fills the scorecard', async () => {
    mockSearch.mockResolvedValue([
      { schemeCode: 111, schemeName: 'Demo Large Cap Fund - Direct Plan - Growth' },
      { schemeCode: 112, schemeName: 'Demo Large Cap Fund - Regular Plan - IDCW' },
    ]);
    mockHistory.mockResolvedValue({
      meta: { scheme_name: 'Demo Large Cap Fund - Direct Plan - Growth', scheme_category: 'Equity Scheme - Large Cap Fund', fund_house: 'Demo MF' },
      data: rows(),
    });
    wrap(<FundCheckView />);
    fireEvent.change(screen.getByLabelText(/Find a fund or ETF/), { target: { value: 'demo large' } });
    const results = await screen.findByLabelText('Fund results');
    expect(await within(results).findByText('IDCW')).toBeInTheDocument();
    fireEvent.click(within(results).getByText('Demo Large Cap Fund - Direct Plan - Growth'));

    expect(await screen.findByTestId('nav-stats')).toHaveTextContent('+12.0%');
    expect(mockHistory).toHaveBeenCalledWith(111);
    expect(screen.getByText('Demo MF')).toBeInTheDocument();
    // Scorecard filled from history: 3-year return and fund age.
    await waitFor(() => expect(screen.getByLabelText('3-year return (CAGR)')).toHaveValue('12'));
    expect(screen.getByLabelText('Fund age')).toHaveValue('6');
    expect(screen.getByTestId('fund-verdict')).toBeInTheDocument();

    // Add the expense ratio + benchmark: vs-benchmark is rated.
    fireEvent.change(screen.getByLabelText('Expense ratio (TER)'), { target: { value: '0.5' } });
    fireEvent.change(screen.getByLabelText('Benchmark 3-year return'), { target: { value: '10' } });
    expect(screen.getByText('3-year return vs benchmark')).toBeInTheDocument();
    expect(screen.getByText('+2.0%')).toBeInTheDocument();

    // Change → back to search, numbers cleared.
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText(/Find a fund or ETF/)).toHaveValue('');
    expect(screen.getByLabelText('Expense ratio (TER)')).toHaveValue('');
  });

  it('warns about IDCW options and shows a data error with retry', async () => {
    mockSearch.mockResolvedValue([{ schemeCode: 9, schemeName: 'X Fund - Regular Plan - IDCW Payout' }]);
    mockHistory.mockRejectedValueOnce(new Error('The fund data service didn’t respond.'));
    wrap(<FundCheckView />);
    fireEvent.change(screen.getByLabelText(/Find a fund or ETF/), { target: { value: 'x fund' } });
    fireEvent.click(await screen.findByText('X Fund - Regular Plan - IDCW Payout'));
    expect(await screen.findByText(/IDCW \(dividend\) option/)).toBeInTheDocument();
    expect(await screen.findByText(/didn’t respond/)).toBeInTheDocument();
    mockHistory.mockResolvedValue({ meta: {}, data: rows() });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('nav-stats')).toBeInTheDocument();
  });

  it('needs 3 letters before searching', () => {
    wrap(<FundCheckView />);
    fireEvent.change(screen.getByLabelText(/Find a fund or ETF/), { target: { value: 'ab' } });
    expect(screen.getByText('Type at least 3 letters.')).toBeInTheDocument();
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('works without search: typed numbers + category', () => {
    wrap(<FundCheckView />);
    fireEvent.click(screen.getByRole('button', { name: 'Index fund' }));
    expect(screen.getByLabelText('Tracking error')).toBeInTheDocument();
    expect(screen.queryByLabelText('Premium / discount to NAV')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Expense ratio (TER)'), { target: { value: '0.1' } });
    expect(screen.getByTestId('fund-verdict')).toHaveTextContent('Strong');
  });

  it('fees tab shows what a higher fee costs', () => {
    wrap(<FundCheckView />);
    fireEvent.click(screen.getByRole('tab', { name: /What fees cost/ }));
    expect(screen.getByTestId('fee-result')).toHaveTextContent(/higher fee of fund B costs you ₹[\d.]+ L over 20 years/);
    fireEvent.change(screen.getByLabelText('Fee of fund B (e.g. Regular)'), { target: { value: '0.6' } });
    expect(screen.getByTestId('fee-result')).toHaveTextContent('Same fee, same result.');
    fireEvent.change(screen.getByLabelText('For how long'), { target: { value: '0' } });
    expect(screen.getByTestId('fee-result')).toHaveTextContent(/Enter an amount/);
  });

  it('overlap tab compares pasted holdings', () => {
    wrap(<FundCheckView />);
    fireEvent.click(screen.getByRole('tab', { name: /Overlap/ }));
    fireEvent.change(screen.getByLabelText('Fund A holdings'), { target: { value: 'HDFC Bank 30\nInfosys 30' } });
    fireEvent.change(screen.getByLabelText('Fund B holdings'), { target: { value: 'HDFC Bank Ltd 25\nInfosys Limited 40' } });
    const r = screen.getByTestId('overlap-result');
    expect(r).toHaveTextContent('55% overlap');
    expect(r).toHaveTextContent('High overlap');
  });

  it('ETF tab explains the difference', () => {
    wrap(<FundCheckView />);
    fireEvent.click(screen.getByRole('tab', { name: /ETF or index fund/ }));
    expect(screen.getByRole('table')).toHaveTextContent('demat');
  });
});
