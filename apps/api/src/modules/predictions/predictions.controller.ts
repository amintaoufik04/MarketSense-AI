import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../news/guards/admin.guard';
import { GeneratePredictionsDto } from './dto/generate-predictions.dto';
import { PredictionsQueryDto } from './dto/predictions-query.dto';
import { PredictionSessionPipe } from './prediction-session.pipe';
import { PredictionWorker } from './prediction.worker';
import { PredictionsService } from './predictions.service';
import type { PredictionSession } from './types/prediction.types';

@Controller('predictions')
export class PredictionsController {
  constructor(
    private readonly predictions: PredictionsService,
    private readonly worker: PredictionWorker,
  ) {}

  @UseGuards(JwtAuthGuard, AdminGuard)
  @Post('generate')
  @HttpCode(200)
  generate(@Body() dto: GeneratePredictionsDto) {
    return this.predictions.generate(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('latest')
  latest() {
    return this.predictions.getLatest();
  }

  @UseGuards(JwtAuthGuard)
  @Get('latest/:session')
  latestBySession(@Param('session', PredictionSessionPipe) session: PredictionSession) {
    return this.predictions.getLatestBySession(session);
  }

  @UseGuards(JwtAuthGuard)
  @Get('status')
  status() {
    const ws = this.worker.getStatus();
    const automaticGeneration = ws.enabled
      ? {
          available: true,
          reason: 'Worker de prédictions actif (PREDICTION_WORKER_ENABLED=true).',
          enabled: ws.enabled,
          pollIntervalSeconds: ws.pollIntervalSeconds,
          startupDelaySeconds: ws.startupDelaySeconds,
          cutoffGraceSeconds: ws.cutoffGraceSeconds,
          catchupDays: ws.catchupDays,
          lastBatch: ws.lastBatch,
        }
      : {
          available: false,
          reason: 'Worker de prédictions désactivé (PREDICTION_WORKER_ENABLED=false).',
          enabled: ws.enabled,
        };
    return this.predictions.getStatus(automaticGeneration);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  list(@Query() query: PredictionsQueryDto) {
    return this.predictions.list(query);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/evidence')
  evidence(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.predictions.getEvidence(id);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id')
  byId(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.predictions.getById(id);
  }
}
