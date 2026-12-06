import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { QueryNewsDto } from './dto/query-news.dto';
import { NewsRepository } from './news.repository';
import type { NewsArticleRecord, NewsStats, PublicNewsArticle } from './types/news.types';

function toPublic(article: NewsArticleRecord): PublicNewsArticle {
  const { canonicalUrl, rawMetadata, ...rest } = article;
  return rest;
}

@Injectable()
export class NewsService {
  constructor(private readonly repository: NewsRepository) {}

  async list(query: QueryNewsDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 12;
    const from = query.from ? new Date(`${query.from}T00:00:00.000Z`) : undefined;
    const to = query.to ? new Date(`${query.to}T23:59:59.999Z`) : undefined;

    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException('La date de début doit précéder la date de fin.');
    }

    const { rows, total } = await this.repository.list({
      page,
      pageSize,
      search: query.search,
      category: query.category,
      sentiment: query.sentiment,
      goldImpact: query.goldImpact,
      impactLevel: query.impactLevel,
      from,
      to,
      sort: query.sort ?? 'published_desc',
    });

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return {
      data: rows.map(toPublic),
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  async findById(id: string): Promise<PublicNewsArticle> {
    const article = await this.repository.findById(id);
    if (!article) throw new NotFoundException('Article introuvable.');
    return toPublic(article);
  }

  async stats(): Promise<NewsStats> {
    return this.repository.stats();
  }
}
