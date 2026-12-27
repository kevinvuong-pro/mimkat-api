import {
  Max,
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsString,
  IsBoolean,
  MaxLength,
  IsOptional,
} from 'class-validator';

import {
  Gender,
  CalendarType,
  LivingStatus,
  DatePrecision,
  MarriageStatus,
  MediaVisibility,
  ParentChildType,
  VerificationStatus,
  GenealogyVisibility,
} from '@/generated/prisma/client';

export enum MemberPositionType {
  ROOT = 'ROOT',
  CHILD = 'CHILD',
  SPOUSE = 'SPOUSE',
}

export class CreateGenealogyDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsString()
  @MaxLength(120)
  slug: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  originPlace?: string;

  @IsOptional()
  @IsString()
  surname?: string;

  @IsOptional()
  @IsEnum(GenealogyVisibility)
  visibility?: GenealogyVisibility;

  @IsOptional()
  @IsUUID()
  defaultRuleSetId?: string;
}

export class UpdateGenealogyDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  originPlace?: string;

  @IsOptional()
  @IsString()
  surname?: string;

  @IsOptional()
  @IsEnum(GenealogyVisibility)
  visibility?: GenealogyVisibility;

  @IsOptional()
  @IsUUID()
  defaultRuleSetId?: string;
}

export class CreateBranchDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @IsOptional()
  @IsUUID()
  parentBranchId?: string;

  @IsOptional()
  @IsUUID()
  headPersonId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  historyNotes?: string;

  @IsOptional()
  @IsInt()
  orderIndex?: number;
}

export class UpdateBranchDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @IsOptional()
  @IsUUID()
  parentBranchId?: string;

  @IsOptional()
  @IsUUID()
  headPersonId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  historyNotes?: string;

  @IsOptional()
  @IsInt()
  orderIndex?: number;
}

export class AddGenealogyPersonDto {
  // === Person identity & demographics ===
  @IsString()
  @MaxLength(200)
  fullName: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  commonName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  courtesyName?: string;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @IsEnum(LivingStatus)
  livingStatus?: LivingStatus;

  @IsOptional()
  @IsEnum(CalendarType)
  birthCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  birthDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  birthYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  birthMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  birthDay?: number;

  @IsOptional()
  @IsBoolean()
  birthIsLeapMonth?: boolean;

  @IsOptional()
  @IsInt()
  birthYearEnd?: number;

  @IsOptional()
  @IsString()
  birthDateText?: string;

  @IsOptional()
  @IsEnum(CalendarType)
  deathCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  deathDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  deathYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  deathMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  deathDay?: number;

  @IsOptional()
  @IsBoolean()
  deathIsLeapMonth?: boolean;

  @IsOptional()
  @IsInt()
  deathYearEnd?: number;

  @IsOptional()
  @IsString()
  deathDateText?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  biography?: string;

  @IsOptional()
  @IsString()
  hometown?: string;

  @IsOptional()
  @IsString()
  birthPlace?: string;

  @IsOptional()
  @IsString()
  burialPlace?: string;

  @IsOptional()
  @IsString()
  occupation?: string;

  @IsOptional()
  @IsString()
  historicalNotes?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  // === Genealogy placement metadata ===
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsString()
  localName?: string;

  @IsOptional()
  @IsInt()
  generationIndex?: number;

  @IsOptional()
  @IsString()
  branchRole?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  birthOrderInFamily?: number;

  @IsOptional()
  @IsBoolean()
  isPatrilineal?: boolean;

  @IsOptional()
  @IsBoolean()
  isPrimaryAncestor?: boolean;

  @IsOptional()
  @IsEnum(MediaVisibility)
  privacyLevel?: MediaVisibility;

  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;

  // === Required tree position ===
  @IsEnum(MemberPositionType)
  positionType: MemberPositionType;

  // When positionType === CHILD
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @IsOptional()
  @IsUUID()
  marriageId?: string;

  @IsOptional()
  @IsEnum(ParentChildType)
  relationType?: ParentChildType;

  // When positionType === SPOUSE
  @IsOptional()
  @IsUUID()
  spouseId?: string;

  @IsOptional()
  @IsEnum(MarriageStatus)
  marriageStatus?: MarriageStatus;

  @IsOptional()
  @IsInt()
  marriageStartYear?: number;

  @IsOptional()
  @IsString()
  marriageStartDateText?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrder?: number;

  // Explicit override when user confirms a namesake is a different person
  @IsOptional()
  @IsBoolean()
  allowDuplicate?: boolean;
}

export class UpdateGenealogyPersonDto {
  // === Person fields ===
  @IsOptional()
  @IsString()
  @MaxLength(200)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  commonName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  courtesyName?: string;

  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsOptional()
  @IsEnum(LivingStatus)
  livingStatus?: LivingStatus;

  @IsOptional()
  @IsEnum(CalendarType)
  birthCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  birthDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  birthYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  birthMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  birthDay?: number;

  @IsOptional()
  @IsBoolean()
  birthIsLeapMonth?: boolean;

  @IsOptional()
  @IsString()
  birthDateText?: string;

  @IsOptional()
  @IsEnum(CalendarType)
  deathCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  deathDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  deathYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  deathMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  deathDay?: number;

  @IsOptional()
  @IsBoolean()
  deathIsLeapMonth?: boolean;

  @IsOptional()
  @IsString()
  deathDateText?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  biography?: string;

  @IsOptional()
  @IsString()
  hometown?: string;

  @IsOptional()
  @IsString()
  birthPlace?: string;

  @IsOptional()
  @IsString()
  burialPlace?: string;

  @IsOptional()
  @IsString()
  occupation?: string;

  @IsOptional()
  @IsString()
  historicalNotes?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  // === GenealogyPerson metadata ===
  @IsOptional()
  @IsUUID()
  branchId?: null | string;

  @IsOptional()
  @IsString()
  localName?: string;

  @IsOptional()
  @IsInt()
  generationIndex?: number;

  @IsOptional()
  @IsString()
  branchRole?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  birthOrderInFamily?: number;

  @IsOptional()
  @IsBoolean()
  isPatrilineal?: boolean;

  @IsOptional()
  @IsBoolean()
  isPrimaryAncestor?: boolean;

  @IsOptional()
  @IsEnum(MediaVisibility)
  privacyLevel?: MediaVisibility;

  @IsOptional()
  @IsString()
  genealogyNotes?: string;
}
