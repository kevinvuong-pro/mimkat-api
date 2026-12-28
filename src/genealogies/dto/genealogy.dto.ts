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
} from '@/generated/prisma/client';

export enum MemberPositionType {
  ROOT = 'ROOT',
  CHILD = 'CHILD',
  SPOUSE = 'SPOUSE',
  STANDALONE = 'STANDALONE',
}

export class CreateGenealogyDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  originPlace?: string;

  @IsOptional()
  @IsString()
  surname?: string;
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
}

export class CreateMarriageDto {
  @IsUUID('4')
  personAId: string;

  @IsOptional()
  @IsUUID('4')
  personBId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  spouseName?: string;

  @IsOptional()
  @IsEnum(Gender)
  spouseGender?: Gender;

  @IsOptional()
  @IsInt()
  spouseBirthYear?: number;

  @IsOptional()
  @IsBoolean()
  allowDuplicate?: boolean;

  @IsOptional()
  @IsEnum(MarriageStatus)
  status?: MarriageStatus;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderA?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderB?: number;

  @IsOptional()
  @IsInt()
  startYear?: number;

  @IsOptional()
  @IsString()
  startDateText?: string;

  @IsOptional()
  @IsInt()
  endYear?: number;

  @IsOptional()
  @IsString()
  endDateText?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateMarriageDto {
  @IsOptional()
  @IsEnum(MarriageStatus)
  status?: MarriageStatus;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderA?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  marriageOrderB?: number;

  @IsOptional()
  @IsInt()
  startYear?: null | number;

  @IsOptional()
  @IsString()
  startDateText?: null | string;

  @IsOptional()
  @IsInt()
  endYear?: null | number;

  @IsOptional()
  @IsString()
  endDateText?: null | string;

  @IsOptional()
  @IsString()
  source?: null | string;

  @IsOptional()
  @IsString()
  notes?: null | string;
}

export class CreateParentChildDto {
  @IsOptional()
  @IsUUID('4')
  parentId?: string;

  @IsOptional()
  @IsUUID('4')
  childId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  newPersonName?: string;

  @IsOptional()
  @IsEnum(Gender)
  newPersonGender?: Gender;

  @IsOptional()
  @IsInt()
  newPersonBirthYear?: number;

  @IsOptional()
  @IsBoolean()
  allowDuplicate?: boolean;

  @IsOptional()
  @IsUUID('4')
  marriageId?: string;

  @IsOptional()
  @IsEnum(ParentChildType)
  relationType?: ParentChildType;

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
}

export class UpdateParentChildDto {
  @IsOptional()
  @IsUUID('4')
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
  source?: null | string;

  @IsOptional()
  @IsString()
  notes?: null | string;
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
  @IsInt()
  generationIndex?: number;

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
  @IsUUID('4')
  parentId?: string;

  @IsOptional()
  @IsUUID('4')
  marriageId?: string;

  @IsOptional()
  @IsEnum(ParentChildType)
  relationType?: ParentChildType;

  // When positionType === SPOUSE
  @IsOptional()
  @IsUUID('4')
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
  commonName?: null | string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  courtesyName?: null | string;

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
  birthYear?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  birthMonth?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  birthDay?: null | number;

  @IsOptional()
  @IsBoolean()
  birthIsLeapMonth?: boolean;

  @IsOptional()
  @IsString()
  birthDateText?: null | string;

  @IsOptional()
  @IsEnum(CalendarType)
  deathCalendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  deathDatePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  deathYear?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  deathMonth?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  deathDay?: null | number;

  @IsOptional()
  @IsBoolean()
  deathIsLeapMonth?: boolean;

  @IsOptional()
  @IsString()
  deathDateText?: null | string;

  @IsOptional()
  @IsString()
  avatarUrl?: null | string;

  @IsOptional()
  @IsString()
  biography?: null | string;

  @IsOptional()
  @IsString()
  hometown?: null | string;

  @IsOptional()
  @IsString()
  birthPlace?: null | string;

  @IsOptional()
  @IsString()
  burialPlace?: null | string;

  @IsOptional()
  @IsString()
  occupation?: null | string;

  @IsOptional()
  @IsString()
  historicalNotes?: null | string;

  @IsOptional()
  @IsString()
  notes?: null | string;

  // === Placement metadata ===
  @IsOptional()
  @IsInt()
  generationIndex?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  birthOrderInFamily?: null | number;

  @IsOptional()
  @IsBoolean()
  isPatrilineal?: boolean;

  @IsOptional()
  @IsBoolean()
  isPrimaryAncestor?: boolean;

  @IsOptional()
  @IsEnum(MediaVisibility)
  privacyLevel?: MediaVisibility;
}
