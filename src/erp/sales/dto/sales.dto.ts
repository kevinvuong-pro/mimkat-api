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
  ValidateNested,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

import { trimOrNull, trimString } from '@/common/utils/dto-transforms.util';

export class QuotationAccessoryInputDto {
  @IsUUID('4')
  accessoryId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateQuotationDto {
  @IsUUID('4')
  customerId!: string;

  @IsUUID('4')
  versionId!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(50)
  discountPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  registrationFee?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  otherFees?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => QuotationAccessoryInputDto)
  accessories?: QuotationAccessoryInputDto[];

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  notes?: null | string;
}

export class ReserveVehicleDto {
  @IsUUID('4')
  vehicleUnitId!: string;
}

export class CancelSalesOrderDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  reason!: string;
}
