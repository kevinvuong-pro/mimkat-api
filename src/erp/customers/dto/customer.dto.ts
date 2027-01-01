import {
  Max,
  Min,
  IsEnum,
  IsUUID,
  IsEmail,
  IsNumber,
  IsString,
  IsBoolean,
  MaxLength,
  IsOptional,
  IsDateString,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { CustomerType } from '@/generated/prisma/client';
import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class CreateCustomerSegmentDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(300)
  description?: null | string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercent?: null | number;
}

export class CreateCustomerDto {
  @IsOptional()
  @IsEnum(CustomerType)
  type?: CustomerType;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  fullName!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(200)
  companyName?: null | string;

  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  phone!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsEmail()
  @MaxLength(150)
  email?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(30)
  nationalId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(30)
  taxCode?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(300)
  address?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(100)
  province?: null | string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(20)
  gender?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  segmentId?: null | string;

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

export class UpdateCustomerDto {
  @IsOptional()
  @IsEnum(CustomerType)
  type?: CustomerType;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  fullName?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(200)
  companyName?: null | string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsEmail()
  @MaxLength(150)
  email?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(30)
  nationalId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(30)
  taxCode?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(300)
  address?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(100)
  province?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  segmentId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  assignedToId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(1000)
  notes?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
