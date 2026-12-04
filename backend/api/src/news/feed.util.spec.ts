import { feedsFor, mergeFeeds, parseFeed, FeedItem } from './feed.util';

const feed = { name: 'Mint', category: 'markets' as const };

describe('parseFeed', () => {
  it('reads RSS items: CDATA links, escaped HTML summaries, dates', () => {
    const xml = `<rss><channel>
      <item>
        <title><![CDATA[Sensex &amp; Nifty climb]]></title>
        <link><![CDATA[https://www.livemint.com/a.html]]></link>
        <description>&lt;a href="x"&gt;Banks&lt;/a&gt; led the rally &amp;amp; more</description>
        <pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate>
      </item>
      <item><title>Guid only</title><link></link><guid>https://example.com/g</guid><description>Comments</description></item>
      <item><title>Bad link</title><link>javascript:alert(1)</link></item>
      <item><title></title><link>https://example.com/empty</link></item>
    </channel></rss>`;
    const items = parseFeed(xml, feed);
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({
      id: 'https://www.livemint.com/a.html',
      title: 'Sensex & Nifty climb',
      summary: 'Banks led the rally & more',
      link: 'https://www.livemint.com/a.html',
      source: 'Mint',
      category: 'markets',
      published: Date.parse('2026-12-03T10:00:00Z'),
    });
    expect(items[1]).toMatchObject({ link: 'https://example.com/g', summary: '' });
    expect(items[2]).toMatchObject({ link: '', id: 'Mint:Bad link' });
  });

  it('reads Atom entries and prefers the alternate link', () => {
    const xml = `<feed><entry><title>Atom story</title>
      <link rel="self" href="https://x.com/self"/><link rel="alternate" href="https://x.com/story"/>
      <summary>Short</summary><updated>2026-12-01T00:00:00Z</updated></entry></feed>`;
    expect(parseFeed(xml, feed)[0]).toMatchObject({ title: 'Atom story', link: 'https://x.com/story', summary: 'Short' });
  });
});

describe('mergeFeeds', () => {
  const item = (source: string, n: number, published: number | null): FeedItem => ({
    id: `${source}${n}`, title: `${source} ${n}`, summary: '', link: `https://${source}.com/${n}`, source, category: 'tech', published,
  });

  it('dedupes by link, sorts newest first, and caps each feed in Top', () => {
    const a = Array.from({ length: 20 }, (_, i) => item('a', i, 1000 - i));
    const b = [item('b', 1, 5000), { ...item('a', 0, 999) }];
    const top = mergeFeeds('top', [a, b]);
    expect(top[0].source).toBe('b');
    expect(top.filter(i => i.source === 'a')).toHaveLength(8);
    expect(new Set(top.map(i => i.link)).size).toBe(top.length);
  });

  it('picks feeds by category', () => {
    expect(feedsFor('science').every(f => f.category === 'science')).toBe(true);
    expect(feedsFor('all').length).toBe(feedsFor('top').length);
  });
});
