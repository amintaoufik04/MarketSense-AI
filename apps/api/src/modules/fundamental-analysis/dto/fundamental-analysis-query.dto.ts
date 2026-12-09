import { Transform } from 'class-transformer';
import { IsISO8601, IsOptional, IsString, MaxLength } from 'class-validator';

export const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' || value === null ? undefined : value;

export const trimToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class FundamentalAnalysisQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsISO8601({ strict: true }, { message: 'La date de début doit être une date ISO 8601 valide.' })
  from?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsISO8601({ strict: true }, { message: 'La date de fin doit être une date ISO 8601 valide.' })
  to?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(64)
  model?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(32)
  promptVersion?: string;
}
