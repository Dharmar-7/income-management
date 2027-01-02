import { notePlainText, noteFirstLine } from '@income/core/noteText';

describe('notePlainText (Notes widget)', () => {
  it('turns checklists and bullets into ☐ ☑ •', () => {
    expect(notePlainText('- [ ] milk\n- [x] bread\n* [X] eggs\n- rice\n+ dal')).toBe('☐ milk\n☑ bread\n☑ eggs\n• rice\n• dal');
  });
  it('drops heading, emphasis, code, quote and link syntax', () => {
    expect(notePlainText('## Trip\n**Book** the *train* and `PNR`\n> call mom\n[site](https://x.y)')).toBe('Trip\nBook the train and PNR\ncall mom\nsite');
  });
  it('removes images, keeps blank lines between paragraphs (max one)', () => {
    expect(notePlainText('a\n\n\n\nb ![pic](http://p)\n\nc')).toBe('a\n\nb\n\nc');
  });
  it('leaves normal text alone (₹, * in maths, emails)', () => {
    expect(notePlainText('Rent ₹12,000 * 2 = ₹24,000\nmail a_b@x.com')).toBe('Rent ₹12,000 * 2 = ₹24,000\nmail a_b@x.com');
  });
  it('handles CRLF and empty input', () => {
    expect(notePlainText('a\r\nb')).toBe('a\nb');
    expect(notePlainText('')).toBe('');
  });
  it('first line skips blanks', () => {
    expect(noteFirstLine('\n\n## Groceries\n- milk')).toBe('Groceries');
  });
});
