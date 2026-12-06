import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { GoldImpact, ImpactLevel, NewsCategory, NewsProviderName, NewsSentiment } from '../../api/news';
import {
  NEWS_GOLD_IMPACT_LABELS,
  NEWS_IMPACT_LEVEL_LABELS,
  NEWS_PROVIDER_LABELS,
  NEWS_SENTIMENT_LABELS,
  newsCategoryLabel,
} from '../../constants/news';

export function NewsCategoryBadge({ category }: { category: NewsCategory }) {
  return (
    <span className={`newsfeed-category newsfeed-category--${category.toLowerCase()}`}>
      {newsCategoryLabel(category)}
    </span>
  );
}

export function NewsProviderBadge({ provider }: { provider: NewsProviderName }) {
  return <span className="newsfeed-provider">{NEWS_PROVIDER_LABELS[provider]}</span>;
}

export function NewsSentimentBadge({ sentiment }: { sentiment: NewsSentiment }) {
  const Icon = sentiment === 'POSITIVE' ? ArrowUpRight : sentiment === 'NEGATIVE' ? ArrowDownRight : Minus;
  return (
    <span className={`newsfeed-badge newsfeed-sentiment sentiment-${sentiment.toLowerCase()}`}>
      <Icon size={11} />
      {NEWS_SENTIMENT_LABELS[sentiment]}
    </span>
  );
}

export function NewsGoldImpactBadge({ impact }: { impact: GoldImpact }) {
  const Icon = impact === 'BULLISH' ? ArrowUpRight : impact === 'BEARISH' ? ArrowDownRight : Minus;
  return (
    <span className={`newsfeed-badge newsfeed-gold-impact gold-${impact.toLowerCase()}`}>
      <Icon size={11} />
      {NEWS_GOLD_IMPACT_LABELS[impact]}
    </span>
  );
}

export function NewsImpactBadge({ level }: { level: ImpactLevel }) {
  return (
    <span className={`newsfeed-badge newsfeed-impact impact-${level.toLowerCase()}`}>
      <i />
      {NEWS_IMPACT_LEVEL_LABELS[level]}
    </span>
  );
}
