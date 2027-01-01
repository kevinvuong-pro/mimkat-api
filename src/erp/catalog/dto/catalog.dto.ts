import {
  Max,
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsArray,
  IsNumber,
  IsString,
  IsBoolean,
  MaxLength,
  IsOptional,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';
import { VehicleFuelType, VehicleColorType, VehicleTransmission } from '@/generated/prisma/client';

export class CreateBrandDto {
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
  @MaxLength(80)
  country?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  logoUrl?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBrandDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(80)
  country?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  logoUrl?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateModelDto {
  @IsUUID('4')
  brandId!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(60)
  segment?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateModelDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(60)
  segment?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateGenerationDto {
  @IsUUID('4')
  modelId!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  name!: string;

  @IsInt()
  @Min(1990)
  @Max(2040)
  yearFrom!: number;

  @IsOptional()
  @IsInt()
  @Min(1990)
  @Max(2040)
  yearTo?: null | number;
}

export class CreateColorDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(20)
  hexCode?: null | string;

  @IsEnum(VehicleColorType)
  type!: VehicleColorType;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateVersionDto {
  @IsUUID('4')
  modelId!: string;

  @IsOptional()
  @IsUUID('4')
  generationId?: null | string;

  @Transform(trimString)
  @IsString()
  @MaxLength(50)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name!: string;

  @IsInt()
  @Min(2000)
  @Max(2040)
  modelYear!: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(150)
  engineSpec?: null | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  displacementCc?: null | number;

  @IsOptional()
  @IsInt()
  @Min(0)
  horsepower?: null | number;

  @IsEnum(VehicleTransmission)
  transmission!: VehicleTransmission;

  @IsEnum(VehicleFuelType)
  fuelType!: VehicleFuelType;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(20)
  drivetrain?: null | string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  seats?: null | number;

  @IsNumber()
  @Min(0)
  listPrice!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  promoPrice?: null | number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  standardEquipment?: string[];

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  imageUrl?: null | string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  colorIds?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateVersionDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(2000)
  @Max(2040)
  modelYear?: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(150)
  engineSpec?: null | string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  listPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  promoPrice?: null | number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  standardEquipment?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateAccessoryDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(80)
  category?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPrice?: null | number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAccessoryDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(80)
  category?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPrice?: null | number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
