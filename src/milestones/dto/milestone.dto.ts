import {
  Max,
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsArray,
  IsString,
  IsBoolean,
  MaxLength,
  MinLength,
  IsOptional,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { DatePrecision, MilestoneType } from '@/generated/prisma/client';
import { trimOrNull, trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';

const normalizePersonIds = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  const rawList = Array.isArray(value) ? value : [value];
  const unique = Array.from(
    new Set(
      rawList
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => item.length > 0),
    ),
  );
  return unique;
};

export class CreateMilestoneDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @Transform(trimString)
  title: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: null | string;

  @IsOptional()
  @IsEnum(MilestoneType)
  type?: MilestoneType;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  personId?: null | string;

  @IsOptional()
  @Transform(normalizePersonIds)
  @IsArray()
  @IsUUID('4', { each: true })
  personIds?: string[];

  @IsOptional()
  @IsBoolean()
  allPersons?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  eventYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  eventMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  eventDay?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  lunarYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  lunarMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  lunarDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  datePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  isLunar?: boolean;

  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;
}

export class UpdateMilestoneDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @Transform(trimString)
  title?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: null | string;

  @IsOptional()
  @IsEnum(MilestoneType)
  type?: MilestoneType;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  personId?: null | string;

  @IsOptional()
  @Transform(normalizePersonIds)
  @IsArray()
  @IsUUID('4', { each: true })
  personIds?: string[];

  @IsOptional()
  @IsBoolean()
  allPersons?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  eventYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  eventMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  eventDay?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  lunarYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  lunarMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  lunarDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  datePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  isLunar?: boolean;

  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;
}

export class QueryMilestonesDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(MilestoneType)
  type?: MilestoneType;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  personId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(120)
  search?: string;
}
