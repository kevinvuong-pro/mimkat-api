import {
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
import { Transform } from 'class-transformer';

import { IsSafeMediaUrl } from '@/common/validators';
import { GenealogyRole, MembershipStatus } from '@/generated/prisma/client';
import { trimOrNull, trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';

export class CreateGenealogyDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Transform(trimString)
  name: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsSafeMediaUrl()
  avatar?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsSafeMediaUrl()
  coverImage?: null | string;

  @IsOptional()
  @IsBoolean()
  isDiscoverable?: boolean;
}

export class UpdateGenealogyDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Transform(trimString)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsSafeMediaUrl()
  avatar?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsSafeMediaUrl()
  coverImage?: null | string;

  @IsOptional()
  @IsBoolean()
  isDiscoverable?: boolean;

  @IsOptional()
  @IsInt()
  expectedVersion?: number;
}

export class TransferOwnershipDto {
  @IsUUID('4')
  newOwnerUserId: string;

  @IsBoolean()
  confirmed: boolean;
}

export class CreateJoinRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(trimString)
  message?: string;
}

export class ReviewMembershipDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(trimString)
  rejectionReason?: string;

  @IsOptional()
  @IsInt()
  expectedVersion?: number;
}

export class UpdateMembershipRoleDto {
  @IsEnum(GenealogyRole)
  role: GenealogyRole;
}

export class QueryMyGenealogiesDto {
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
  @IsEnum(GenealogyRole)
  role?: GenealogyRole;
}

export class QueryDiscoverGenealogiesDto {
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
}

export class QueryMyJoinRequestsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;
}

export class QueryMembershipsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(GenealogyRole)
  role?: GenealogyRole;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class QueryGenealogyAuditLogsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(80)
  action?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(60)
  entityType?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  entityId?: string;
}
