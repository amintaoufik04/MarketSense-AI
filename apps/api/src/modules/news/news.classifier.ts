import { Injectable } from '@nestjs/common';
import type { ClassifiedArticle, NewsCategory, ProviderArticle } from './types/news.types';

type Rule = { category: NewsCategory; pattern: RegExp };

/**
 * Deterministic keyword classification only.
 *
 * The provider sentiment is entity-level (Marketaux) and must not be read as
 * the impact on gold. No AI analysis is performed in this phase, so sentiment,
 * gold impact and impact level stay UNKNOWN unless a provider supplies a
 * reliable article-level value.
 */
const RULES: Rule[] = [
  { category: 'FED', pattern: /\b(fed|federal reserve|fomc|powell|federal funds|monetary policy|rate cut|rate hike)\b/i },
  { category: 'INFLATION', pattern: /\b(inflation|deflation|disinflation|cpi|pce|consumer price|producer price|price index)\b/i },
  { category: 'EMPLOYMENT', pattern: /\b(nfp|nonfarm|non-farm|payrolls?|unemployment|jobless|jobs report|employment|labou?r market|adp)\b/i },
  { category: 'GEOPOLITICS', pattern: /\b(geopolitic\w*|war|conflict|sanctions?|middle east|ukraine|russia|israel|iran|military|missile|ceasefire|tariffs?)\b/i },
  { category: 'USD', pattern: /\b(usd|dollar|dxy|greenback|treasury yields?|bond yields?|yields)\b/i },
  { category: 'ECONOMY', pattern: /\b(economy|economic|gdp|recession|growth|retail sales|pmi|ism|manufacturing|consumer confidence|housing|trade balance|deficit)\b/i },
  { category: 'GOLD', pattern: /\b(gold|xauusd|xau|precious metals?|bullion|central bank gold)\b/i },
];

@Injectable()
export class NewsClassifier {
  classify(article: ProviderArticle): ClassifiedArticle {
    const text = [article.title, article.description, article.summary].filter(Boolean).join(' ');
    const category = RULES.find((rule) => rule.pattern.test(text))?.category ?? 'OTHER';

    return {
      ...article,
      category,
      sentiment: 'UNKNOWN',
      goldImpact: 'UNKNOWN',
      impactLevel: 'UNKNOWN',
    };
  }
}
