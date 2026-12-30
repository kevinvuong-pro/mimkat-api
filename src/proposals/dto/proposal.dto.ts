import {
  IsIn,
  IsInt,
  IsEnum,
  IsUUID,
  IsObject,
  IsString,
  MaxLength,
  IsOptional,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { ProposalType, ProposalStatus } from '@/generated/prisma/client';
import { trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';

export class CreateProposalDto {
  @IsEnum(ProposalType)
  type: ProposalType;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  targetEntityType?: string;

  @IsOptional()
  @IsUUID('4')
  targetEntityId?: string;

  @IsOptional()
  @IsInt()
  baseVersion?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(trimString)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(trimString)
  reason?: string;

  @IsObject()
  payload: Record<string, unknown>;
}

export class ReviewProposalDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(trimString)
  rejectionReason?: string;

  @IsOptional()
  @IsInt()
  expectedVersion?: number;
}

export class QueryProposalsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(ProposalStatus)
  status?: ProposalStatus;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(ProposalType)
  type?: ProposalType;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['true', 'false'])
  mineOnly?: string;
}
