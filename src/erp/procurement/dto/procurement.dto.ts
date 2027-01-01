import {
  Max,
  Min,
  IsInt,
  IsUUID,
  IsArray,
  IsNumber,
  IsString,
  MaxLength,
  IsOptional,
  ArrayMinSize,
  IsDateString,
  ValidateNested,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class PurchaseOrderItemInputDto {
  @IsUUID('4')
  versionId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsNumber()
  @Min(0)
  unitCost!: number;
}

export class CreatePurchaseOrderDto {
  @IsUUID('4')
  supplierId!: string;

  @IsOptional()
  @IsDateString()
  expectedDate?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  notes?: null | string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderItemInputDto)
  items!: PurchaseOrderItemInputDto[];
}

export class ReceivePoVehicleInputDto {
  @IsUUID('4')
  purchaseOrderItemId!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  vin!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(40)
  engineNumber?: null | string;

  @IsOptional()
  @IsUUID('4')
  exteriorColorId?: null | string;

  @IsUUID('4')
  warehouseId!: string;

  @IsInt()
  @Min(2000)
  @Max(2040)
  manufactureYear!: number;
}

export class ReceivePoVehiclesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceivePoVehicleInputDto)
  vehicles!: ReceivePoVehicleInputDto[];
}
