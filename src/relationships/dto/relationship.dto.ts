import { Max, Min, IsInt, IsEnum, IsUUID, IsString, IsOptional } from 'class-validator';

import {
  SiblingType,
  CalendarType,
  DatePrecision,
  MarriageStatus,
  ParentChildType,
  VerificationStatus,
} from '@/generated/prisma/client';

export class CreateParentChildDto {
  @IsUUID()
  genealogyId: string;

  @IsUUID()
  parentId: string;

  @IsUUID()
  childId: string;

  @IsOptional()
  @IsUUID()
  marriageId?: string;

  @IsEnum(ParentChildType)
  relationType: ParentChildType;

  @IsOptional()
  @IsInt()
  @Min(1)
  birthOrder?: number;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;
}

export class UpdateParentChildDto {
  @IsOptional()
  @IsUUID()
  marriageId?: null | string;

  @IsOptional()
  @IsEnum(ParentChildType)
  relationType?: ParentChildType;

  @IsOptional()
  @IsInt()
  @Min(1)
  birthOrder?: null | number;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;
}

export class CreateMarriageDto {
  @IsUUID()
  genealogyId: string;

  @IsUUID()
  personAId: string;

  @IsUUID()
  personBId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderA?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderB?: number;

  @IsOptional()
  @IsEnum(MarriageStatus)
  status?: MarriageStatus;

  @IsOptional()
  @IsEnum(CalendarType)
  startCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  startDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  startYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  startMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  startDay?: number;

  @IsOptional()
  @IsString()
  startDateText?: string;

  @IsOptional()
  @IsEnum(CalendarType)
  endCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  endDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  endYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  endMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  endDay?: number;

  @IsOptional()
  @IsString()
  endDateText?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;
}

export class UpdateMarriageDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderA?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderB?: number;

  @IsOptional()
  @IsEnum(MarriageStatus)
  status?: MarriageStatus;

  @IsOptional()
  @IsInt()
  startYear?: number;

  @IsOptional()
  @IsInt()
  endYear?: number;

  @IsOptional()
  @IsString()
  startDateText?: string;

  @IsOptional()
  @IsString()
  endDateText?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;
}

export class CreateSiblingDto {
  @IsUUID()
  genealogyId: string;

  @IsUUID()
  personAId: string;

  @IsUUID()
  personBId: string;

  @IsEnum(SiblingType)
  siblingType: SiblingType;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;
}

export class AddEvidenceDto {
  @IsUUID()
  genealogyId: string;

  @IsOptional()
  @IsUUID()
  parentChildId?: string;

  @IsOptional()
  @IsUUID()
  marriageId?: string;

  @IsOptional()
  @IsUUID()
  siblingId?: string;

  @IsOptional()
  @IsUUID()
  mediaId?: string;

  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  sourceRef?: string;
}
