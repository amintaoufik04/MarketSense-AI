import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminGuard } from './guards/admin.guard';
import { NewsClassifier } from './news.classifier';
import { NewsSyncService } from './news-sync.service';
import { NewsController } from './news.controller';
import { NewsRepository } from './news.repository';
import { NewsService } from './news.service';
import { readIntEnv } from './news.utils';
import { FinnhubNewsProvider } from './providers/finnhub.provider';
import { MarketauxNewsProvider } from './providers/marketaux.provider';
import { NEWS_PROVIDERS } from './providers/news-provider.interface';

@Module({
  imports: [AuthModule],
  controllers: [NewsController],
  providers: [
    NewsRepository,
    NewsService,
    NewsClassifier,
    NewsSyncService,
    AdminGuard,
    {
      provide: NEWS_PROVIDERS,
      useFactory: () => {
        const timeoutMs = readIntEnv('NEWS_PROVIDER_TIMEOUT_MS', 8000, 1000, 120000);
        return [
          new MarketauxNewsProvider({ apiKey: process.env.MARKETAUX_API_KEY, timeoutMs }),
          new FinnhubNewsProvider({ apiKey: process.env.FINNHUB_API_KEY, timeoutMs }),
        ];
      },
    },
  ],
  exports: [NewsRepository],
})
export class NewsModule {}
