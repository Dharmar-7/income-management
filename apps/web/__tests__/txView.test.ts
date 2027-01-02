import {
  activeFilterCount, customLabel, customRange, dayLabel, DEFAULT_FILTERS, filterParams, groupByDay, periodLabel, periodRange, signedAmount, summarize,
} from '@income/core/txView';
import {
  extensionForMime, fileIcon, fileKindLabel, isPreviewableImage, isSafeToOpenInBrowser, resolveMimeType,
} from '@income/core/fileTypes';

const NOW = new Date(2026, 11, 28, 15, 30); // Mon 28 Dec 2026, local time

describe('periodRange', () => {
  it('covers whole local months, ending on the last millisecond', () => {
    const r = periodRange('this-month', NOW)!;
    expect(r.from).toEqual(new Date(2026, 11, 1));
    expect(r.to).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
  });
  it('last month crosses the year boundary in January', () => {
    const r = periodRange('last-month', new Date(2027, 0, 5))!;
    expect(r.from).toEqual(new Date(2026, 11, 1));
    expect(r.to).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
  });
  it('last 3 months includes this month; this year runs to 31 Dec', () => {
    expect(periodRange('last-3', NOW)!.from).toEqual(new Date(2026, 9, 1));
    expect(periodRange('this-year', NOW)!.to).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
  });
  it('handles a leap-year February', () => {
    expect(periodRange('this-month', new Date(2028, 1, 10))!.to.getDate()).toBe(29);
  });
  it('all time has no range', () => expect(periodRange('all', NOW)).toBeNull());
});

describe('picked dates (📅 Pick date)', () => {
  it('one day is that whole local day', () => {
    expect(customRange('2026-12-05')).toEqual({ from: new Date(2026, 11, 5), to: new Date(2026, 11, 5, 23, 59, 59, 999) });
    expect(customRange('', '2026-12-05')).toEqual(customRange('2026-12-05'));
  });
  it('a range covers both end days, and reversed days are swapped', () => {
    const r = customRange('2026-12-28', '2027-01-03')!;
    expect(r.from).toEqual(new Date(2026, 11, 28));
    expect(r.to).toEqual(new Date(2027, 0, 3, 23, 59, 59, 999));
    expect(customRange('2027-01-03', '2026-12-28')).toEqual(r);
  });
  it('nothing or nonsense gives no range', () => {
    expect(customRange('', '')).toBeNull();
    expect(customRange('2027-02-31')).toBeNull();
    expect(customRange('5/12/2026')).toBeNull();
  });
  it('labels and query params', () => {
    expect(customLabel('2027-01-05')).toMatch(/📅 5 Jan,? 2027/);
    expect(customLabel('2027-01-01', '2027-01-05')).toMatch(/📅 1 Jan – 5 Jan,? 2027/);
    expect(customLabel('2026-12-28', '2027-01-03')).toMatch(/📅 28 Dec,? 2026 – 3 Jan,? 2027/);
    expect(customLabel()).toBe('📅 Pick date');
    expect(periodLabel({ period: 'this-month' })).toBe('This month');
    const p = filterParams({ ...DEFAULT_FILTERS, period: 'custom', from: '2026-12-05' }, NOW);
    expect(p.dateFrom).toBe(new Date(2026, 11, 5).toISOString());
    expect(p.dateTo).toBe(new Date(2026, 11, 5, 23, 59, 59, 999).toISOString());
    expect(activeFilterCount({ ...DEFAULT_FILTERS, period: 'custom', from: '2026-12-05' })).toBe(1);
  });
});

describe('filterParams', () => {
  it('defaults to newest first with no filters', () => {
    expect(filterParams(DEFAULT_FILTERS, NOW)).toEqual({ sortBy: 'date', sortOrder: 'desc' });
  });
  it('maps every filter, trims search and turns sort into sortBy/sortOrder', () => {
    const p = filterParams({
      search: '  swiggy ', type: 'DEBIT', source: 'SMS', period: 'this-month', categoryId: 'c1', bankId: 'none', sort: 'smallest',
    }, NOW);
    expect(p).toMatchObject({
      search: 'swiggy', type: 'DEBIT', source: 'SMS', categoryId: 'c1', bankId: 'none', sortBy: 'amount', sortOrder: 'asc',
    });
    expect(new Date(p.dateFrom)).toEqual(new Date(2026, 11, 1));
    expect(filterParams({ ...DEFAULT_FILTERS, sort: 'biggest' }, NOW)).toMatchObject({ sortBy: 'amount', sortOrder: 'desc' });
    expect(filterParams({ ...DEFAULT_FILTERS, sort: 'oldest' }, NOW)).toMatchObject({ sortBy: 'date', sortOrder: 'asc' });
    expect(filterParams({ ...DEFAULT_FILTERS, search: '   ' }, NOW)).not.toHaveProperty('search');
  });
  it('counts active filters, ignoring search and sort', () => {
    expect(activeFilterCount({ ...DEFAULT_FILTERS, search: 'x', sort: 'oldest' })).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, type: 'CREDIT', period: 'last-3', bankId: 'b' })).toBe(3);
  });
});

describe('day grouping', () => {
  it('labels today, yesterday, this year and other years', () => {
    expect(dayLabel(new Date(2026, 11, 28, 0, 5), NOW)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 27, 23, 59), NOW)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 11, 22), NOW)).toMatch(/22 Dec/);
    expect(dayLabel(new Date(2026, 11, 22), NOW)).not.toMatch(/2026/);
    expect(dayLabel(new Date(2025, 11, 22), NOW)).toMatch(/2025/);
  });
  it('groups consecutive rows by local day with each day net', () => {
    const rows = [
      { id: 'a', date: new Date(2026, 11, 28, 10).toISOString(), type: 'DEBIT', amount: 100.1 },
      { id: 'b', date: new Date(2026, 11, 28, 9).toISOString(), type: 'CREDIT', amount: 500 },
      { id: 'c', date: new Date(2026, 11, 28, 8).toISOString(), type: 'TRANSFER', amount: 999 },
      { id: 'd', date: new Date(2026, 11, 26, 8).toISOString(), type: 'INVESTMENT', amount: 1000 },
    ];
    const s = groupByDay(rows, NOW);
    expect(s.map(x => x.title)).toEqual(['Today', expect.stringMatching(/26 Dec/)]);
    expect(s[0].data.map(r => r.id)).toEqual(['a', 'b', 'c']);
    expect(s[0].net).toBe(399.9);
    expect(s[1].net).toBe(-1000);
  });
  it('signs money in and out; transfers are neutral', () => {
    expect(signedAmount({ type: 'REFUND', amount: 5 })).toBe(5);
    expect(signedAmount({ type: 'DEBIT', amount: 5 })).toBe(-5);
    expect(signedAmount({ type: 'TRANSFER', amount: 5 })).toBe(0);
  });
  it('returns no sections for no rows', () => expect(groupByDay([], NOW)).toEqual([]));
});

describe('summarize', () => {
  it('adds refunds to received and counts all types', () => {
    expect(summarize({
      DEBIT: { amount: 900, count: 3 }, CREDIT: { amount: 5000, count: 1 }, REFUND: { amount: 100, count: 1 },
      INVESTMENT: { amount: 2000, count: 1 }, TRANSFER: { amount: 50, count: 2 },
    })).toMatchObject({ spent: 900, received: 5100, invested: 2000, count: 8 });
  });
  it('copes with missing totals', () => {
    expect(summarize(undefined)).toMatchObject({ spent: 0, received: 0, count: 0 });
  });
});

describe('fileTypes', () => {
  it('trusts a real reported type, otherwise guesses from the extension', () => {
    expect(resolveMimeType('image/png', 'x.jpg')).toBe('image/png');
    expect(resolveMimeType('', 'Rent.DOCX')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(resolveMimeType('application/octet-stream', 'sheet.xlsx')).toMatch(/spreadsheetml/);
    expect(resolveMimeType(undefined, 'mystery.qqq')).toBe('application/octet-stream');
    expect(resolveMimeType(null, 'noext')).toBe('application/octet-stream');
  });
  it('picks download extensions', () => {
    expect(extensionForMime('image/jpeg')).toBe('jpg');
    expect(extensionForMime('application/pdf')).toBe('pdf');
    expect(extensionForMime('text/html')).toBe('html');
    expect(extensionForMime('application/octet-stream')).toBe('bin');
    expect(extensionForMime('weird')).toBe('bin');
  });
  it('labels and icons', () => {
    expect(fileKindLabel('application/vnd.ms-excel')).toBe('Spreadsheet');
    expect(fileIcon('application/zip')).toBe('🗜️');
    expect(fileIcon('application/x-unknown')).toBe('📎');
  });
  it('never treats SVG/HTML as safe to open in the site, and HEIC is not previewable', () => {
    expect(isPreviewableImage('image/svg+xml')).toBe(false);
    expect(isPreviewableImage('image/heic')).toBe(false);
    expect(isSafeToOpenInBrowser('text/html')).toBe(false);
    expect(isSafeToOpenInBrowser('image/svg+xml')).toBe(false);
    expect(isSafeToOpenInBrowser('application/pdf')).toBe(true);
  });
});

describe('document names', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { downloadName, defaultDocName } = require('@income/core/fileTypes');
  it('adds the right extension once, and keeps unknown types’ own extension', () => {
    expect(downloadName('Policy', 'application/pdf')).toBe('Policy.pdf');
    expect(downloadName('Policy.pdf', 'application/pdf')).toBe('Policy.pdf');
    expect(downloadName('backup.qqq', 'application/octet-stream')).toBe('backup.qqq');
    expect(downloadName('backup', 'application/octet-stream')).toBe('backup.bin');
  });
  it('drops the extension from the default name except for unknown types', () => {
    expect(defaultDocName('Rent agreement.docx', 'application/msword')).toBe('Rent agreement');
    expect(defaultDocName('backup.qqq', 'application/octet-stream')).toBe('backup.qqq');
  });
});

describe('MIME safety', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ft = require('@income/core/fileTypes');
  it('compares the bare type, so padding/case/params cannot sneak SVG or HTML through', () => {
    expect(ft.bareMime(' Image/SVG+XML ; charset=utf-8')).toBe('image/svg+xml');
    for (const sneaky of ['image/svg+xml ', 'IMAGE/SVG+XML', 'image/svg+xml;x=1', 'text/html ', 'image/x-anything']) {
      expect(ft.isSafeToOpenInBrowser(sneaky)).toBe(false);
      expect(ft.isPreviewableImage(sneaky)).toBe(false);
    }
    expect(ft.isPreviewableImage('IMAGE/PNG ')).toBe(true);
  });
  it('rejects malformed reported types and falls back to the extension', () => {
    expect(ft.isValidMime('image/png')).toBe(true);
    expect(ft.isValidMime('image/png, text/html')).toBe(false);
    expect(ft.resolveMimeType('bad type', 'a.pdf')).toBe('application/pdf');
    expect(ft.resolveMimeType('IMAGE/PNG; q=1', 'a.bin')).toBe('image/png');
  });
});
