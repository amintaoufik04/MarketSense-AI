import { ExternalLink, Newspaper } from 'lucide-react';
import type { NewsArticle } from '../../api/news';
import { formatRelativeMinutes, formatUtcDateTime } from '../../lib/format';
import {
  NewsCategoryBadge,
  NewsGoldImpactBadge,
  NewsImpactBadge,
  NewsProviderBadge,
  NewsSentimentBadge,
} from './NewsBadges';
import NewsAnalysis from './NewsAnalysis';

type NewsFeedItemProps = {
  article: NewsArticle;
  compact?: boolean;
  showAnalysis?: boolean;
  isAdmin?: boolean;
};

export default function NewsFeedItem({
  article,
  compact = false,
  showAnalysis = false,
  isAdmin = false,
}: NewsFeedItemProps) {
  const summary = article.summary || article.description;
  const relevance =
    article.goldRelevance == null ? null : `${Math.round(Math.max(0, Math.min(1, article.goldRelevance)) * 100)} %`;

  return (
    <article className={`newsfeed-item${compact ? ' newsfeed-item--compact' : ''}`}>
      {article.imageUrl ? (
        <img
          className="newsfeed-thumb"
          src={article.imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      ) : (
        <div className="newsfeed-thumb newsfeed-thumb--fallback" aria-hidden="true">
          <Newspaper size={18} />
        </div>
      )}

      <div className="newsfeed-body">
        <div className="newsfeed-top">
          <NewsCategoryBadge category={article.category} />
          <NewsProviderBadge provider={article.provider} />
          {relevance ? <span className="newsfeed-relevance">Pertinence or {relevance}</span> : null}
        </div>

        <h3>
          {article.sourceUrl ? (
            <a href={article.sourceUrl} target="_blank" rel="noopener noreferrer">
              {article.title}
              <ExternalLink size={12} />
            </a>
          ) : (
            article.title
          )}
        </h3>

        {summary ? <p className="newsfeed-summary">{summary}</p> : null}

        <div className="newsfeed-meta">
          <span>{article.sourceName ?? 'Source externe'}</span>
          <i />
          <span title={formatUtcDateTime(article.publishedAt)}>{formatRelativeMinutes(article.publishedAt)}</span>
          <span className="newsfeed-utc">{formatUtcDateTime(article.publishedAt)}</span>
        </div>

        <div className="newsfeed-tags">
          <NewsSentimentBadge sentiment={article.sentiment} />
          <NewsGoldImpactBadge impact={article.goldImpact} />
          <NewsImpactBadge level={article.impactLevel} />
        </div>

        {showAnalysis ? <NewsAnalysis articleId={article.id} isAdmin={isAdmin} /> : null}
      </div>
    </article>
  );
}
