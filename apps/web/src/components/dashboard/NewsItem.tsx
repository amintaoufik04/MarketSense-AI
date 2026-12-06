import type { NewsArticle } from '../../data/dashboard';
import { formatRelativeMinutes, formatUtcDateTime } from '../../lib/format';
import { DataStatusBadge, ImpactBadge, TrendBadge } from './Badges';

const TONE_BY_CATEGORY: Record<string, string> = {
  FED: 'amber',
  Inflation: 'blue',
  Géopolitique: 'green',
  NFP: 'amber',
  USD: 'blue',
};

export default function NewsItem({ article, index }: { article: NewsArticle; index: number }) {
  const tone = TONE_BY_CATEGORY[article.category] ?? 'blue';

  return (
    <article className="news-item dash-news-item">
      <div className={`news-index ${tone}`}>{String(index + 1).padStart(2, '0')}</div>
      <div className="news-body">
        <div className="dash-news-top">
          <span className="news-category">{article.category}</span>
          <DataStatusBadge status={article.sourceType} />
        </div>
        <h3>{article.title}</h3>
        <p className="dash-news-summary">{article.summary}</p>
        <div className="news-meta">
          {article.source}
          <i />
          <span title={formatUtcDateTime(article.publishedAt)}>{formatRelativeMinutes(article.publishedAt)}</span>
        </div>
      </div>
      <div className="news-tags dash-news-tags">
        <TrendBadge trend={article.sentiment} />
        <ImpactBadge impact={article.impact} />
      </div>
    </article>
  );
}
