import { IsEnum, IsUUID, IsString, MaxLength, IsOptional } from 'class-validator';

import { MembershipRole, MembershipStatus } from '@/generated/prisma/client';

export class RequestMembershipDto {
  @IsUUID('4')
  genealogyId: string;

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
}

export class UpdateMembershipDto {
  @IsOptional()
  @IsEnum(MembershipRole)
  role?: MembershipRole;
}

export class ListMembershipsQueryDto {
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;
}
