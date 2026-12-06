import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import {
  NEWS_CATEGORIES,
  NEWS_GOLD_IMPACTS,
  NEWS_IMPACT_LEVELS,
  NEWS_SENTIMENTS,
  type GoldImpact,
  type ImpactLevel,
  type NewsCategory,
  type NewsSentiment,
} from '../types/news.types';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);
const trimToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class QueryNewsDto {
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
  @Max(50)
  pageSize?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...NEWS_CATEGORIES])
  category?: NewsCategory;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...NEWS_SENTIMENTS])
  sentiment?: NewsSentiment;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...NEWS_GOLD_IMPACTS])
  goldImpact?: GoldImpact;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn([...NEWS_IMPACT_LEVELS])
  impactLevel?: ImpactLevel;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La date doit être au format YYYY-MM-DD.' })
  from?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La date doit être au format YYYY-MM-DD.' })
  to?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['published_desc', 'published_asc'])
  sort?: 'published_desc' | 'published_asc';
}
