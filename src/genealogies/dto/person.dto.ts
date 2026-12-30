import {
  Max,
  Min,
  IsIn,
  IsInt,
  IsEnum,
  IsUUID,
  IsString,
  IsBoolean,
  MaxLength,
  MinLength,
  IsOptional,
  ValidateIf,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

import { IsSafeMediaUrl } from '@/common/validators';
import { trimOrNull, trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';
import { Gender, DatePrecision, MarriageStatus, ParentChildType } from '@/generated/prisma/client';

export class CreatePersonDto {
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  @Transform(trimString)
  fullName: string;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsSafeMediaUrl()
  avatar?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(5000)
  biography?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(200)
  birthPlace?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(200)
  deathPlace?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(2000)
  notes?: null | string;

  @IsOptional()
  @IsBoolean()
  isDeceased?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  birthYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  birthMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  birthDay?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  birthLunarYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  birthLunarMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  birthLunarDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  birthDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  birthIsLunar?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  deathYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  deathMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  deathDay?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  deathLunarYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  deathLunarMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  deathLunarDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  deathDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  deathIsLunar?: boolean;
}

export class UpdatePersonDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  @Transform(trimString)
  fullName?: string;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsSafeMediaUrl()
  avatar?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(5000)
  biography?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(200)
  birthPlace?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(200)
  deathPlace?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(2000)
  notes?: null | string;

  @IsOptional()
  @IsBoolean()
  isDeceased?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  birthYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  birthMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  birthDay?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  birthLunarYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  birthLunarMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  birthLunarDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  birthDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  birthIsLunar?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  deathYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  deathMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  deathDay?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  deathLunarYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  deathLunarMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  deathLunarDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  deathDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  deathIsLunar?: boolean;

  @IsOptional()
  @IsInt()
  expectedVersion?: number;
}

export class LinkPersonAccountDto {
  @IsUUID('4')
  userId: string;
}

export class CreateParentChildDto {
  @IsUUID('4')
  parentId: string;

  @IsUUID('4')
  childId: string;

  @IsOptional()
  @IsEnum(ParentChildType)
  type?: ParentChildType;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: null | string;
}

export class CreateMarriageDto {
  @IsUUID('4')
  personId: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  spousePersonId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(160)
  spouseName?: null | string;

  @IsOptional()
  @IsEnum(Gender)
  spouseGender?: Gender;

  @IsOptional()
  @IsEnum(MarriageStatus)
  status?: MarriageStatus;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  startYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  startMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  startDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  startDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  startIsLunar?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  endYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  endMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  endDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  endDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  endIsLunar?: boolean;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(1000)
  notes?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateMarriageDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  spousePersonId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(160)
  spouseName?: null | string;

  @IsOptional()
  @IsEnum(Gender)
  spouseGender?: Gender;

  @IsOptional()
  @IsEnum(MarriageStatus)
  status?: MarriageStatus;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  startYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  startMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  startDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  startDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  startIsLunar?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  endYear?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(12)
  endMonth?: null | number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  endDay?: null | number;

  @IsOptional()
  @IsEnum(DatePrecision)
  endDatePrecision?: DatePrecision;

  @IsOptional()
  @IsBoolean()
  endIsLunar?: boolean;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(1000)
  notes?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsInt()
  expectedVersion?: number;
}

export class QueryGraphDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  focusPersonId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  depth?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;
}

export class QueryPersonsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['true', 'false'])
  isDeceased?: string;
}
