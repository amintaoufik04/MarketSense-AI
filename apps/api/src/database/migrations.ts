export type Migration = {
  id: string;
  sql: string;
};

export const MIGRATIONS: Migration[] = [
  {
    id: '001_create_news_articles',
    sql: `
      CREATE TABLE IF NOT EXISTS news_articles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider VARCHAR(40) NOT NULL,
        external_id VARCHAR(255) NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        summary TEXT,
        source_name VARCHAR(255),
        source_url TEXT,
        canonical_url TEXT,
        image_url TEXT,
        language VARCHAR(16),
        published_at TIMESTAMPTZ NOT NULL,
        category VARCHAR(24) NOT NULL DEFAULT 'OTHER'
          CHECK (category IN ('FED', 'INFLATION', 'EMPLOYMENT', 'USD', 'GEOPOLITICS', 'GOLD', 'ECONOMY', 'OTHER')),
        sentiment VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (sentiment IN ('POSITIVE', 'NEGATIVE', 'NEUTRAL', 'UNKNOWN')),
        gold_relevance DOUBLE PRECISION,
        gold_impact VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (gold_impact IN ('BULLISH', 'BEARISH', 'NEUTRAL', 'UNKNOWN')),
        impact_level VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (impact_level IN ('LOW', 'MEDIUM', 'HIGH', 'UNKNOWN')),
        raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT news_articles_provider_external_id_key UNIQUE (provider, external_id)
      );

      CREATE INDEX IF NOT EXISTS idx_news_articles_published_at ON news_articles (published_at DESC);
      CREATE INDEX IF NOT EXISTS idx_news_articles_category ON news_articles (category);
      CREATE INDEX IF NOT EXISTS idx_news_articles_sentiment ON news_articles (sentiment);
      CREATE INDEX IF NOT EXISTS idx_news_articles_gold_impact ON news_articles (gold_impact);
      CREATE INDEX IF NOT EXISTS idx_news_articles_impact_level ON news_articles (impact_level);
      CREATE INDEX IF NOT EXISTS idx_news_articles_provider ON news_articles (provider);
      CREATE INDEX IF NOT EXISTS idx_news_articles_source_url ON news_articles (source_url);
      CREATE UNIQUE INDEX IF NOT EXISTS ux_news_articles_canonical_url
        ON news_articles (canonical_url)
        WHERE canonical_url IS NOT NULL;
    `,
  },
  {
    id: '002_create_news_sync_runs',
    sql: `
      CREATE TABLE IF NOT EXISTS news_sync_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        trigger_source VARCHAR(16) NOT NULL
          CHECK (trigger_source IN ('STARTUP', 'SCHEDULED', 'MANUAL')),
        status VARCHAR(16) NOT NULL
          CHECK (status IN ('RUNNING', 'SUCCESS', 'PARTIAL', 'SKIPPED', 'FAILED')),
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        finished_at TIMESTAMPTZ,
        duration_ms INTEGER,
        providers JSONB NOT NULL DEFAULT '[]'::jsonb,
        articles_fetched INTEGER NOT NULL DEFAULT 0,
        articles_inserted INTEGER NOT NULL DEFAULT 0,
        articles_updated INTEGER NOT NULL DEFAULT 0,
        duplicates_skipped INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        triggered_by UUID
      );

      CREATE INDEX IF NOT EXISTS idx_news_sync_runs_started_at ON news_sync_runs (started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_news_sync_runs_status ON news_sync_runs (status);
    `,
  },
  {
    id: '003_create_fundamental_analyses',
    sql: `
      CREATE TABLE IF NOT EXISTS fundamental_analyses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        news_article_id UUID NOT NULL REFERENCES news_articles(id) ON DELETE CASCADE,
        status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED')),
        sentiment VARCHAR(16)
          CHECK (sentiment IN ('POSITIVE', 'NEGATIVE', 'NEUTRAL')),
        gold_impact VARCHAR(16)
          CHECK (gold_impact IN ('BULLISH', 'BEARISH', 'NEUTRAL')),
        impact_level VARCHAR(16)
          CHECK (impact_level IN ('LOW', 'MEDIUM', 'HIGH')),
        confidence SMALLINT
          CHECK (confidence BETWEEN 0 AND 100),
        confidence_explanation TEXT,
        economic_explanation TEXT,
        uncertainty TEXT,
        key_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
        model VARCHAR(64) NOT NULL,
        provider VARCHAR(32) NOT NULL DEFAULT 'gemini',
        prompt_version VARCHAR(32) NOT NULL,
        latency_ms INTEGER,
        usage JSONB NOT NULL DEFAULT '{}'::jsonb,
        attempt_count SMALLINT NOT NULL DEFAULT 0
          CHECK (attempt_count >= 0),
        error_code VARCHAR(48),
        error_message TEXT,
        analyzed_at TIMESTAMPTZ,
        next_attempt_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_fundamental_analyses_news_version
          UNIQUE (news_article_id, prompt_version, model)
      );

      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_news_article_id
        ON fundamental_analyses (news_article_id);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_status_next_attempt
        ON fundamental_analyses (status, next_attempt_at);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_gold_impact
        ON fundamental_analyses (gold_impact);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_sentiment
        ON fundamental_analyses (sentiment);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_analyzed_at
        ON fundamental_analyses (analyzed_at DESC);
    `,
  },
  {
    id: '004_add_fundamental_analysis_lease_token',
    sql: `
      ALTER TABLE fundamental_analyses
        ADD COLUMN IF NOT EXISTS lease_token VARCHAR(64);

      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_lease_token
        ON fundamental_analyses (lease_token)
        WHERE lease_token IS NOT NULL;
    `,
  },
];
