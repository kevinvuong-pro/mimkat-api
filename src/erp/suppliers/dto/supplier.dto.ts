import {
  Max,
  Min,
  IsInt,
  IsEnum,
  IsEmail,
  IsString,
  IsBoolean,
  MaxLength,
  IsOptional,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { SupplierType } from '@/generated/prisma/client';
import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class CreateSupplierDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsEnum(SupplierType)
  type?: SupplierType;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  contactPerson?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(30)
  phone?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsEmail()
  @MaxLength(150)
  email?: null | string;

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
  @MaxLength(120)
  bankName?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(50)
  bankAccount?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermsDays?: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(1000)
  notes?: null | string;
}

export class UpdateSupplierDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsEnum(SupplierType)
  type?: SupplierType;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  contactPerson?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(30)
  phone?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsEmail()
  @MaxLength(150)
  email?: null | string;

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
  @MaxLength(120)
  bankName?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(50)
  bankAccount?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermsDays?: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(1000)
  notes?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
