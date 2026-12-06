import type { NewsArticle as ApiNewsArticle } from '../../api/news';
import NewsFeedItem from '../news/NewsFeedItem';

export type NewsItemArticle = {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  category: string;
  summary: string;
};

function toApiArticle(article: NewsItemArticle | ApiNewsArticle): ApiNewsArticle {
  if ('provider' in article) return article;
  return {
    id: article.id,
    provider: 'marketaux',
    externalId: article.id,
    title: article.title,
    description: article.summary,
    summary: article.summary,
    sourceName: article.source,
    sourceUrl: null,
    imageUrl: null,
    language: 'fr',
    publishedAt: article.publishedAt,
    category: 'OTHER',
    sentiment: 'UNKNOWN',
    goldRelevance: null,
    goldImpact: 'UNKNOWN',
    impactLevel: 'UNKNOWN',
    firstSeenAt: article.publishedAt,
    lastSeenAt: article.publishedAt,
    createdAt: article.publishedAt,
    updatedAt: article.publishedAt,
  };
}

export default function NewsItem({ article }: { article: NewsItemArticle | ApiNewsArticle }) {
  return <NewsFeedItem article={toApiArticle(article)} compact />;
}
