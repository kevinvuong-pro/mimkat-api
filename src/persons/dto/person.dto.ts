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
  UserPersonLinkType,
} from '@/generated/prisma/client';

export class CreatePersonDto {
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
}

export class UpdatePersonDto {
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
}

export class LinkUserPersonDto {
  @IsUUID()
  userId: string;

  @IsEnum(UserPersonLinkType)
  linkType: UserPersonLinkType;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ProposeIdentityLinkDto {
  @IsUUID()
  sourcePersonId: string;

  @IsUUID()
  targetPersonId: string;

  @IsOptional()
  @IsUUID()
  genealogyId?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  evidenceText?: string;
}
