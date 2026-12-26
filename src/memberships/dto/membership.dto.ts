import { IsEnum, IsUUID, IsString, MaxLength, IsOptional } from 'class-validator';

import { MembershipRole, MembershipStatus } from '@/generated/prisma/client';

export class RequestMembershipDto {
  @IsUUID('4')
  genealogyId: string;

  @IsOptional()
  @IsUUID('4')
  branchId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  requestNote?: string;
}

export class ReviewMembershipDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reviewNote?: string;

  @IsOptional()
  @IsEnum(MembershipRole)
  role?: MembershipRole;

  @IsOptional()
  @IsUUID('4')
  branchId?: string;
}

export class UpdateMembershipDto {
  @IsOptional()
  @IsEnum(MembershipRole)
  role?: MembershipRole;

  @IsOptional()
  @IsUUID('4')
  branchId?: null | string;
}

export class ListMembershipsQueryDto {
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;

  @IsOptional()
  @IsUUID('4')
  branchId?: string;
}
