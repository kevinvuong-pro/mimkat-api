import { IsEnum, IsUUID, IsObject, IsString, IsOptional } from 'class-validator';

import { ApprovalActionType } from '@/generated/prisma/client';

export class CreateApprovalRequestDto {
  @IsOptional()
  @IsUUID()
  genealogyId?: string;

  @IsString()
  entityType: string;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsEnum(ApprovalActionType)
  actionType: ApprovalActionType;

  @IsOptional()
  @IsObject()
  beforeSnapshot?: Record<string, unknown>;

  @IsObject()
  proposedData: Record<string, unknown>;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpdateApprovalRequestDto {
  @IsOptional()
  @IsObject()
  proposedData?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class ReviewApprovalRequestDto {
  @IsOptional()
  @IsString()
  note?: string;
}
