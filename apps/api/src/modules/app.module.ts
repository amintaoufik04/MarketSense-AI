import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { FundamentalAnalysisModule } from './fundamental-analysis/fundamental-analysis.module';
import { NewsModule } from './news/news.module';
import { PredictionsModule } from './predictions/predictions.module';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    NewsModule,
    FundamentalAnalysisModule,
    PredictionsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
