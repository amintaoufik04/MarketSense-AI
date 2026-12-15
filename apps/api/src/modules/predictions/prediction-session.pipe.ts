import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import {
  PREDICTION_SESSIONS,
  type PredictionSession,
} from './types/prediction.types';

@Injectable()
export class PredictionSessionPipe implements PipeTransform<string, PredictionSession> {
  transform(value: string): PredictionSession {
    const normalized = String(value ?? '').trim().toUpperCase();
    if (!PREDICTION_SESSIONS.includes(normalized as PredictionSession)) {
      throw new BadRequestException(
        `Session invalide. Valeurs autorisées: ${PREDICTION_SESSIONS.join(', ')}.`,
      );
    }
    return normalized as PredictionSession;
  }
}
