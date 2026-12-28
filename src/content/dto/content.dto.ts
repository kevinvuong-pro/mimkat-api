import {
  Max,
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsString,
  IsBoolean,
  IsISO8601,
  MaxLength,
  IsOptional,
} from 'class-validator';

import {
  EventType,
  RsvpStatus,
  CalendarType,
  DatePrecision,
  MediaVisibility,
} from '@/generated/prisma/client';

export class CreateTimelineEventDto {
  @IsUUID()
  genealogyId: string;

  @IsOptional()
  @IsUUID()
  personId?: string;

  @IsString()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsEnum(CalendarType)
  calendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  datePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  eventYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  eventMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  eventDay?: number;

  @IsOptional()
  @IsBoolean()
  isLeapMonth?: boolean;

  @IsOptional()
  @IsString()
  dateText?: string;
}

export class CreateClanEventDto {
  @IsUUID()
  genealogyId: string;

  @IsOptional()
  @IsUUID()
  personId?: string;

  @IsString()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsEnum(EventType)
  type?: EventType;

  @IsOptional()
  @IsEnum(CalendarType)
  calendar?: CalendarType;

  @IsOptional()
  @IsInt()
  eventYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  eventMonth?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  eventDay?: number;

  @IsOptional()
  @IsBoolean()
  isLeapMonth?: boolean;

  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @IsOptional()
  @IsISO8601()
  endsAt?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  reminderDaysBefore?: number;
}

export class RsvpEventDto {
  @IsEnum(RsvpStatus)
  status: RsvpStatus;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateAlbumDto {
  @IsUUID()
  genealogyId: string;

  @IsString()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;
}

export class CreateMediaItemDto {
  @IsUUID()
  genealogyId: string;

  @IsOptional()
  @IsUUID()
  albumId?: string;

  @IsOptional()
  @IsUUID()
  personId?: string;

  @IsString()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  storageKey: string;

  @IsString()
  mimeType: string;

  @IsInt()
  @Min(0)
  sizeBytes: number;

  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;

  @IsOptional()
  @IsBoolean()
  isDocument?: boolean;
}

export class UploadMediaItemDto {
  @IsUUID('4')
  genealogyId: string;

  @IsOptional()
  @IsUUID('4')
  albumId?: string;

  @IsOptional()
  @IsUUID('4')
  personId?: string;

  @IsString()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;

  @IsOptional()
  @IsString()
  isDocument?: string;
}

export class UpdateTimelineEventDto {
  @IsOptional()
  @IsUUID()
  personId?: null | string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: null | string;

  @IsOptional()
  @IsString()
  category?: null | string;

  @IsOptional()
  @IsEnum(CalendarType)
  calendar?: CalendarType;

  @IsOptional()
  @IsEnum(DatePrecision)
  datePrecision?: DatePrecision;

  @IsOptional()
  @IsInt()
  eventYear?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  eventMonth?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  eventDay?: null | number;

  @IsOptional()
  @IsBoolean()
  isLeapMonth?: boolean;

  @IsOptional()
  @IsString()
  dateText?: null | string;
}

export class UpdateClanEventDto {
  @IsOptional()
  @IsUUID()
  personId?: null | string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: null | string;

  @IsOptional()
  @IsString()
  location?: null | string;

  @IsOptional()
  @IsEnum(EventType)
  type?: EventType;

  @IsOptional()
  @IsEnum(CalendarType)
  calendar?: CalendarType;

  @IsOptional()
  @IsInt()
  eventYear?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  eventMonth?: null | number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  eventDay?: null | number;

  @IsOptional()
  @IsBoolean()
  isLeapMonth?: boolean;

  @IsOptional()
  @IsBoolean()
  isRecurring?: boolean;

  @IsOptional()
  @IsISO8601()
  startsAt?: null | string;

  @IsOptional()
  @IsISO8601()
  endsAt?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  reminderDaysBefore?: null | number;
}

export class UpdateAlbumDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: null | string;

  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;
}

export class UpdateMediaItemDto {
  @IsOptional()
  @IsUUID()
  albumId?: null | string;

  @IsOptional()
  @IsUUID()
  personId?: null | string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: null | string;

  @IsOptional()
  @IsEnum(MediaVisibility)
  visibility?: MediaVisibility;

  @IsOptional()
  @IsBoolean()
  isDocument?: boolean;
}
