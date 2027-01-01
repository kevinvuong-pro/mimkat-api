import {
  Min,
  IsEnum,
  IsUUID,
  IsEmail,
  IsNumber,
  IsString,
  MaxLength,
  IsOptional,
  IsDateString,
} from 'class-validator';
import { Transform } from 'class-transformer';

import {
  LeadSource,
  LeadStatus,
  InteractionType,
  TestDriveStatus,
} from '@/generated/prisma/client';
import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class CreateLeadDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  fullName!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  phone!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsEmail()
  email?: null | string;

  @IsOptional()
  @IsEnum(LeadSource)
  source?: LeadSource;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(200)
  interestedModelText?: null | string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  budgetAmount?: null | number;

  @IsOptional()
  @IsDateString()
  expectedCloseDate?: null | string;

  @IsOptional()
  @IsDateString()
  nextFollowUpAt?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  assignedToId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(1000)
  notes?: null | string;
}

export class TransitionLeadStatusDto {
  @IsEnum(LeadStatus)
  status!: LeadStatus;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  lostReason?: null | string;
}

export class CreateInteractionDto {
  @IsOptional()
  @IsUUID('4')
  customerId?: string;

  @IsOptional()
  @IsUUID('4')
  leadId?: string;

  @IsOptional()
  @IsEnum(InteractionType)
  type?: InteractionType;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(150)
  subject?: null | string;

  @Transform(trimString)
  @IsString()
  @MaxLength(2000)
  content!: string;

  @IsOptional()
  @IsDateString()
  followUpAt?: null | string;
}

export class CreateTestDriveDto {
  @IsUUID('4')
  leadId!: string;

  @IsOptional()
  @IsUUID('4')
  vehicleUnitId?: null | string;

  @IsDateString()
  scheduledAt!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(40)
  licenseNumber?: null | string;
}

export class UpdateTestDriveDto {
  @IsEnum(TestDriveStatus)
  status!: TestDriveStatus;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(1000)
  feedback?: null | string;
}
