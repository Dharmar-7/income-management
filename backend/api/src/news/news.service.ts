import { Injectable } from '@nestjs/common';
import { NEWS_FEEDS, NewsFeed, NewsItem, parseNewsItems } from './news.util';
import { FeedCategory, FeedItem, feedsFor, mergeFeeds, parseFeed } from './feed.util';

const UA = 'Mozilla/5.0 (compatible; VeloraNews/1.0)';
const TIMEOUT_MS = 9_000;
const PER_FEED = 40;
// Headlines for the website are shared by every visitor, so one fetch serves
// everyone for a few minutes: kinder to publishers and faster to open.
const FEED_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class NewsService {
  private readonly feedCache = new Map<FeedCategory, { at: number; items: FeedItem[] }>();
  private readonly inFlight = new Map<FeedCategory, Promise<FeedItem[]>>();

  // Fetch + parse every feed. Server-side has no CORS limits, and a
  // slow/dead feed just contributes nothing (never throws).
  async fetchAll(): Promise<NewsItem[]> {
    const batches = await Promise.all(
      NEWS_FEEDS.map(async f => {
        const xml = await this.fetchXml(f);
        return xml ? parseNewsItems(xml, f).slice(0, PER_FEED) : [];
      }),
    );
    return batches.flat();
  }

  // Headline cards for the website's News page (GET /news/feed). Cached in
  // memory; concurrent callers share one fetch. A failed refresh keeps serving
  // the last good list rather than an empty page.
  async feed(category: FeedCategory): Promise<FeedItem[]> {
    const hit = this.feedCache.get(category);
    if (hit && Date.now() - hit.at < FEED_TTL_MS) return hit.items;

    let pending = this.inFlight.get(category);
    if (!pending) {
      pending = this.loadFeed(category).finally(() => this.inFlight.delete(category));
      this.inFlight.set(category, pending);
    }
    const items = await pending;
    if (items.length) {
      this.feedCache.set(category, { at: Date.now(), items });
      return items;
    }
    return hit?.items ?? [];
  }

  private async loadFeed(category: FeedCategory): Promise<FeedItem[]> {
    const batches = await Promise.all(
      feedsFor(category).map(async f => {
        const xml = await this.fetchXml(f);
        return xml ? parseFeed(xml, f) : [];
      }),
    );
    return mergeFeeds(category, batches);
  }

  private async fetchXml(feed: NewsFeed): Promise<string | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(feed.url, {
        headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
        signal: ctrl.signal,
      });
      return res.ok ? await res.text() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
