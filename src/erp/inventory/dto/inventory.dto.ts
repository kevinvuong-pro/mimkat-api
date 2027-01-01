import {
  Max,
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsNumber,
  IsString,
  MaxLength,
  IsOptional,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { VehicleStatus } from '@/generated/prisma/client';
import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class ReceiveVehicleUnitDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  vin!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(40)
  engineNumber?: null | string;

  @IsUUID('4')
  versionId!: string;

  @IsOptional()
  @IsUUID('4')
  exteriorColorId?: null | string;

  @IsUUID('4')
  warehouseId!: string;

  @IsInt()
  @Min(2000)
  @Max(2040)
  manufactureYear!: number;

  @IsNumber()
  @Min(0)
  purchasePrice!: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  notes?: null | string;
}

export class CreateTransferDto {
  @IsUUID('4')
  vehicleUnitId!: string;

  @IsUUID('4')
  toWarehouseId!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  reason?: null | string;
}

export class AdjustVehicleStatusDto {
  @IsEnum(VehicleStatus)
  status!: VehicleStatus;

  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  note!: string;
}
