import {
  Min,
  IsInt,
  IsEnum,
  IsUUID,
  IsNumber,
  IsString,
  MaxLength,
  IsOptional,
  IsDateString,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';
import { RepairOrderStatus, RepairOrderItemType } from '@/generated/prisma/client';

export class CreateServiceAppointmentDto {
  @IsUUID('4')
  customerId!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(20)
  plateNumber!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  vehicleInfo!: string;

  @IsDateString()
  scheduledAt!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  serviceType!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  notes?: null | string;
}

export class CreateRepairOrderDto {
  @IsUUID('4')
  customerId!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(20)
  plateNumber!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  vehicleInfo!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  mileageKm?: null | number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  complaint?: null | string;
}

export class AddRepairOrderItemDto {
  @IsEnum(RepairOrderItemType)
  type!: RepairOrderItemType;

  @Transform(trimString)
  @IsString()
  @MaxLength(200)
  description!: string;

  @IsOptional()
  @IsUUID('4')
  partId?: null | string;

  @IsOptional()
  @IsUUID('4')
  warehouseId?: null | string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsNumber()
  @Min(0)
  unitPrice!: number;
}

export class TransitionRepairOrderStatusDto {
  @IsEnum(RepairOrderStatus)
  status!: RepairOrderStatus;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  inspectionNotes?: null | string;
}
