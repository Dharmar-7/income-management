import { categoryTxHref, cycleRange } from '@/app/reports/ReportView';

describe('Report → Transactions category links', () => {
  it('covers the calendar month by default', () => {
    expect(cycleRange(2027, 2)).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(categoryTxHref('c1', 2026, 12)).toBe('/transactions?categoryId=c1&type=DEBIT&period=custom&from=2026-12-01&to=2026-12-31');
  });

  it('follows a pay cycle the same way the server does', () => {
    expect(cycleRange(2027, 1, 28)).toEqual({ from: '2026-12-28', to: '2027-01-27' });
    expect(cycleRange(2027, 1, 10)).toEqual({ from: '2027-01-10', to: '2027-02-09' });
  });
});
