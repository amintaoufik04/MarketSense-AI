import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsISO8601,
  Matches,
} from 'class-validator';
import {
  PREDICTION_SESSIONS,
  type PredictionSession,
} from '../types/prediction.types';

export const PREDICTION_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const trimToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class GeneratePredictionsDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PREDICTION_SESSIONS.length)
  @ArrayUnique()
  @IsIn([...PREDICTION_SESSIONS], { each: true })
  sessions?: PredictionSession[];

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(PREDICTION_DATE_ONLY, {
    message: 'La date de référence doit respecter le format YYYY-MM-DD.',
  })
  @IsISO8601({ strict: true }, {
    message: 'La date de référence doit être une date valide.',
  })
  referenceDate?: string;
}
