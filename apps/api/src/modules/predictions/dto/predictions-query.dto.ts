import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  MARKET_PREDICTION_STATUSES,
  type MarketPredictionStatus,
} from '../types/market-prediction.types';
import {
  PREDICTION_DIRECTIONS,
  PREDICTION_SESSIONS,
  type PredictionDirection,
  type PredictionSession,
} from '../types/prediction.types';
import { PREDICTION_DATE_ONLY, trimToUndefined } from './generate-predictions.dto';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' || value === null ? undefined : value;

export class PredictionsQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...PREDICTION_SESSIONS])
  session?: PredictionSession;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...MARKET_PREDICTION_STATUSES])
  status?: MarketPredictionStatus;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...PREDICTION_DIRECTIONS])
  direction?: PredictionDirection;

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(PREDICTION_DATE_ONLY, {
    message: 'from doit respecter le format YYYY-MM-DD.',
  })
  from?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(PREDICTION_DATE_ONLY, {
    message: 'to doit respecter le format YYYY-MM-DD.',
  })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
