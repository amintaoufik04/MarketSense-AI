import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FundamentalAnalysisModule } from '../fundamental-analysis/fundamental-analysis.module';
import { FundamentalAnalysisRepository } from '../fundamental-analysis/fundamental-analysis.repository';
import { MigrationService } from '../../database/migration.service';
import { MarketPredictionRepository } from './market-prediction.repository';
import { PredictionWorker } from './prediction.worker';
import { PredictionsController } from './predictions.controller';
import { PredictionsService } from './predictions.service';

@Module({
  imports: [AuthModule, FundamentalAnalysisModule],
  controllers: [PredictionsController],
  providers: [
    MarketPredictionRepository,
    {
      provide: PredictionsService,
      useFactory: (
        analyses: FundamentalAnalysisRepository,
        predictions: MarketPredictionRepository,
      ) => new PredictionsService(analyses, predictions),
      inject: [FundamentalAnalysisRepository, MarketPredictionRepository],
    },
    {
      provide: PredictionWorker,
      useFactory: (migrations: MigrationService, predictions: PredictionsService) =>
        new PredictionWorker(migrations, predictions),
      inject: [MigrationService, PredictionsService],
    },
  ],
  exports: [PredictionsService, MarketPredictionRepository],
})
export class PredictionsModule {}
