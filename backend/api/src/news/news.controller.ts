import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ArticleService } from './article.service';
import { NewsService } from './news.service';
import { FEED_CATEGORIES, FeedCategory } from './feed.util';

// Auth-guarded (JWT check only, no database) so it isn't an open proxy.
@Controller('news')
@UseGuards(ClerkAuthGuard)
export class NewsController {
  constructor(
    private readonly articles: ArticleService,
    private readonly news: NewsService,
  ) {}

  // GET /news/feed?category=top|markets|tech|science|all — headline cards for
  // the website (browsers can't fetch publisher RSS directly).
  @Get('feed')
  feed(@Query('category') category = 'top') {
    if (!FEED_CATEGORIES.includes(category as FeedCategory)) {
      throw new BadRequestException(`category must be one of ${FEED_CATEGORIES.join(', ')}`);
    }
    return this.news.feed(category as FeedCategory);
  }

  // GET /news/article?url=<article link> — reader-view text for the app.
  @Get('article')
  article(@Query('url') url = '') {
    return this.articles.read(url);
  }
}
