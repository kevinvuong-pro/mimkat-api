import {
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsString,
  IsBoolean,
  MaxLength,
  IsOptional,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { WarehouseType } from '@/generated/prisma/client';
import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class CreateWarehouseDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsEnum(WarehouseType)
  type?: WarehouseType;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(300)
  address?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  managerId?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  capacity?: null | number;
}

export class UpdateWarehouseDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsEnum(WarehouseType)
  type?: WarehouseType;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(300)
  address?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  managerId?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  capacity?: null | number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
