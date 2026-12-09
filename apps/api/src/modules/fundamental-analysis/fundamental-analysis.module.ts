import { Module } from '@nestjs/common';
import { MigrationService } from '../../database/migration.service';
import { AuthModule } from '../auth/auth.module';
import { NewsModule } from '../news/news.module';
import { NewsRepository } from '../news/news.repository';
import { readIntEnv } from '../news/news.utils';
import { AiAnalysisClient, resolveAiTimeoutMs } from './ai-analysis.client';
import { FundamentalAnalysisController } from './fundamental-analysis.controller';
import { FundamentalAnalysisInsightsController } from './fundamental-analysis-insights.controller';
import { FundamentalAnalysisRepository } from './fundamental-analysis.repository';
import { FundamentalAnalysisWorker } from './fundamental-analysis.worker';
import {
  FUNDAMENTAL_PROMPT_VERSION,
  FundamentalAnalysisService,
} from './fundamental-analysis.service';

@Module({
  imports: [AuthModule, NewsModule],
  controllers: [FundamentalAnalysisController, FundamentalAnalysisInsightsController],
  providers: [
    FundamentalAnalysisRepository,
    {
      provide: AiAnalysisClient,
      useFactory: () =>
        new AiAnalysisClient({
          serviceUrl: process.env.AI_SERVICE_URL,
          token: process.env.AI_INTERNAL_TOKEN,
          timeoutMs: resolveAiTimeoutMs(process.env.GEMINI_TIMEOUT_SECONDS),
        }),
    },
    {
      provide: FundamentalAnalysisService,
      useFactory: (news: NewsRepository, analyses: FundamentalAnalysisRepository, ai: AiAnalysisClient) =>
        new FundamentalAnalysisService(news, analyses, ai, {
          model: process.env.GEMINI_MODEL,
          promptVersion: FUNDAMENTAL_PROMPT_VERSION,
          maxAttempts: readIntEnv('ANALYSIS_MAX_ATTEMPTS', 3, 1, 10),
          retryBaseDelayMs: Math.max(
            30_000,
            readIntEnv('ANALYSIS_POLL_INTERVAL_SECONDS', 60, 5, 3600) * 1000,
          ),
        }),
      inject: [NewsRepository, FundamentalAnalysisRepository, AiAnalysisClient],
    },
    {
      provide: FundamentalAnalysisWorker,
      useFactory: (
        analyses: FundamentalAnalysisRepository,
        analysis: FundamentalAnalysisService,
        migrations: MigrationService,
      ) =>
        new FundamentalAnalysisWorker(analyses, analysis, migrations, {
          model: process.env.GEMINI_MODEL,
          promptVersion: FUNDAMENTAL_PROMPT_VERSION,
        }),
      inject: [
        FundamentalAnalysisRepository,
        FundamentalAnalysisService,
        MigrationService,
      ],
    },
  ],
  exports: [FundamentalAnalysisRepository],
})
export class FundamentalAnalysisModule {}
