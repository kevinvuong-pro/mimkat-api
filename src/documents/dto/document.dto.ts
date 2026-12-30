import {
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

import { DocumentAccessLevel } from '@/generated/prisma/client';
import { trimOrNull, trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';

const parseBooleanInput = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
};

const parsePersonIdsInput = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  let items: unknown[] = [];
  if (Array.isArray(value)) {
    items = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        items = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return value;
      }
    } else {
      items = trimmed.split(',');
    }
  } else {
    return value;
  }
  return Array.from(
    new Set(
      items
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter((item) => item.length > 0),
    ),
  );
};

export class CreateDocumentCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Transform(trimString)
  name: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class UpdateDocumentCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Transform(trimString)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}

export class CreateDocumentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Transform(trimString)
  name: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(1000)
  description?: null | string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  categoryId?: null | string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  personId?: null | string;

  @IsOptional()
  @Transform(parsePersonIdsInput)
  @IsArray()
  @IsUUID('4', { each: true })
  personIds?: string[];

  @IsOptional()
  @Transform(parseBooleanInput)
  @IsBoolean()
  allPersons?: boolean;

  @IsOptional()
  @Transform(emptyToUndefined)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  milestoneId?: null | string;

  @IsOptional()
  @IsEnum(DocumentAccessLevel)
  accessLevel?: DocumentAccessLevel;
}

export class UpdateDocumentDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Transform(trimString)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(1000)
  description?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  categoryId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  personId?: null | string;

  @IsOptional()
  @Transform(parsePersonIdsInput)
  @IsArray()
  @IsUUID('4', { each: true })
  personIds?: string[];

  @IsOptional()
  @Transform(parseBooleanInput)
  @IsBoolean()
  allPersons?: boolean;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID('4')
  milestoneId?: null | string;

  @IsOptional()
  @IsEnum(DocumentAccessLevel)
  accessLevel?: DocumentAccessLevel;
}

export class QueryDocumentsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  categoryId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  personId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  milestoneId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(120)
  search?: string;
}
