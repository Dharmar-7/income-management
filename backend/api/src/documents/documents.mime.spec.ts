import { normaliseMime } from './documents.service';

describe('normaliseMime (documents vault accepts any type, stored clean)', () => {
  it('keeps clean types and lower-cases / strips params and padding', () => {
    expect(normaliseMime('application/pdf')).toBe('application/pdf');
    expect(normaliseMime(' Image/PNG ')).toBe('image/png');
    expect(normaliseMime('text/plain; charset=utf-8')).toBe('text/plain');
    expect(normaliseMime('application/vnd.openxmlformats-officedocument.wordprocessingml.document'))
      .toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });
  it('turns anything malformed into generic binary', () => {
    for (const bad of ['', 'png', 'image/png, text/html', 'image/ png', 'a/b/c', '<script>', 'x'.repeat(60) + '/' + 'y'.repeat(60)]) {
      expect(normaliseMime(bad)).toBe('application/octet-stream');
    }
  });
  it('strips padding that could slip SVG past a client check', () => {
    expect(normaliseMime('image/svg+xml ')).toBe('image/svg+xml');
  });
});
