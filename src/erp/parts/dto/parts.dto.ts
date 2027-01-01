import { Transform } from 'class-transformer';
import { Min, IsInt, IsUUID, IsNumber, IsString, MaxLength, IsOptional } from 'class-validator';

import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class CreateSparePartDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  sku!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsUUID('4')
  categoryId?: null | string;

  @IsOptional()
  @IsUUID('4')
  supplierId?: null | string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  unit?: string;

  @IsNumber()
  @Min(0)
  costPrice!: number;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  minStockLevel?: number;
}

export class PartStockMovementDto {
  @IsUUID('4')
  partId!: string;

  @IsUUID('4')
  warehouseId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  note?: null | string;
}
