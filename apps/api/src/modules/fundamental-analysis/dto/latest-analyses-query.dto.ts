import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  FUNDAMENTAL_ANALYSIS_STATUSES,
  FUNDAMENTAL_GOLD_IMPACTS,
  FUNDAMENTAL_IMPACT_LEVELS,
  FUNDAMENTAL_SENTIMENTS,
  type FundamentalAnalysisStatus,
  type FundamentalGoldImpact,
  type FundamentalImpactLevel,
  type FundamentalSentiment,
} from '../types/fundamental-analysis.types';
import {
  emptyToUndefined,
  FundamentalAnalysisQueryDto,
} from './fundamental-analysis-query.dto';

export class LatestFundamentalAnalysesQueryDto extends FundamentalAnalysisQueryDto {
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

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...FUNDAMENTAL_ANALYSIS_STATUSES])
  status?: FundamentalAnalysisStatus;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...FUNDAMENTAL_SENTIMENTS])
  sentiment?: FundamentalSentiment;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...FUNDAMENTAL_GOLD_IMPACTS])
  goldImpact?: FundamentalGoldImpact;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...FUNDAMENTAL_IMPACT_LEVELS])
  impactLevel?: FundamentalImpactLevel;
}
