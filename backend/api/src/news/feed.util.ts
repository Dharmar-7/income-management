// Full headline cards for the website's News page: title, summary, link, source
// and date. The phone fetches feeds straight from publishers (no CORS limit in
// React Native); browsers can't, so the website asks this server instead.
// The parser is a server copy of apps/mobile/lib/newsFeeds.ts (parseFeed) — keep
// the two in sync. The feed catalogue is NEWS_FEEDS in news.util.ts.

import { NEWS_FEEDS, NewsCategory, NewsFeed } from './news.util';

export type FeedCategory = 'top' | NewsCategory | 'all';
export const FEED_CATEGORIES: FeedCategory[] = ['top', 'markets', 'tech', 'science', 'all'];

export interface FeedItem {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: string;
  category: NewsCategory;
  published: number | null; // epoch ms
}

function stripCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–',
};

function codePoint(code: number): string {
  try {
    return Number.isFinite(code) ? String.fromCodePoint(code) : '';
  } catch {
    return '';
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => codePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED[name] ?? m);
}

// Decode, strip tags, decode again: handles CDATA-wrapped HTML and HTML-escaped
// markup (ET's descriptions are literally `&lt;a&gt;…`).
function clean(raw: string | null, cap: number): string {
  if (!raw) return '';
  let out = decodeEntities(stripCdata(raw));
  out = decodeEntities(out.replace(/<[^>]+>/g, ' '));
  out = out.replace(/\s+/g, ' ').trim();
  if (out.length > cap) out = out.slice(0, cap - 1).replace(/\s+\S*$/, '').trimEnd() + '…';
  return out;
}

function firstTag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : null;
}

function atomLink(block: string): string | null {
  const alternate =
    block.match(/<link\b[^>]*\brel=["']alternate["'][^>]*\bhref=["']([^"']+)["']/i) ||
    block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']alternate["']/i);
  if (alternate) return alternate[1];
  return block.match(/<link\b[^>]*\bhref=["']([^"']+)["']/i)?.[1] ?? null;
}

export function parseFeed(xml: string, feed: Pick<NewsFeed, 'name' | 'category'>): FeedItem[] {
  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const re = isAtom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const items: FeedItem[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const title = clean(firstTag(block, 'title'), 180);
    if (!title) continue;

    let link = '';
    if (isAtom) link = atomLink(block) ?? '';
    else {
      const raw = stripCdata(firstTag(block, 'link') ?? '').trim();
      if (/^https?:/i.test(raw)) link = raw;
      else {
        const guid = stripCdata(firstTag(block, 'guid') ?? '').trim();
        if (/^https?:/i.test(guid)) link = guid;
      }
    }
    link = decodeEntities(stripCdata(link)).trim();
    // Only real web links get through — the website renders these as hrefs.
    if (link && !/^https?:\/\//i.test(link)) link = '';

    let summary = clean(isAtom ? firstTag(block, 'summary') ?? firstTag(block, 'content') : firstTag(block, 'description'), 220);
    if (/^(comments?|read more|continue reading|read article|more)$/i.test(summary)) summary = '';

    const rawDate = isAtom
      ? firstTag(block, 'published') ?? firstTag(block, 'updated')
      : firstTag(block, 'pubDate') ?? firstTag(block, 'dc:date') ?? firstTag(block, 'date');
    let published: number | null = null;
    if (rawDate) {
      const t = Date.parse(stripCdata(rawDate).trim());
      if (!Number.isNaN(t)) published = t;
    }

    items.push({ id: link || `${feed.name}:${title}`, title, summary, link, source: feed.name, category: feed.category, published });
  }
  return items;
}

export function feedsFor(category: FeedCategory): NewsFeed[] {
  if (category === 'top' || category === 'all') return NEWS_FEEDS;
  return NEWS_FEEDS.filter(f => f.category === category);
}

// Same shaping as the phone: "top" caps each feed's share so one busy
// publisher can't crowd out the rest; "all" is the wide pool used for search.
export function mergeFeeds(category: FeedCategory, batches: FeedItem[][]): FeedItem[] {
  const perFeed = category === 'top' ? 8 : category === 'all' ? 40 : 100;
  const seen = new Set<string>();
  const merged = batches
    .flatMap(b => b.slice(0, perFeed))
    .filter(item => {
      const key = (item.link || item.title).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  merged.sort((a, b) => (b.published ?? 0) - (a.published ?? 0));
  const cap = category === 'top' ? 60 : category === 'all' ? 600 : 50;
  return merged.slice(0, cap);
}
