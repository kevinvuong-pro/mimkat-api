import { Transform } from 'class-transformer';
import { Min, IsEnum, IsUUID, IsNumber, IsString, MaxLength, IsOptional } from 'class-validator';

import { trimOrNull } from '@/common/utils/dto-transforms.util';
import { PaymentMethod, FinanceCategory, FinanceTransactionType } from '@/generated/prisma/client';

export class RecordFinanceTransactionDto {
  @IsEnum(FinanceTransactionType)
  type!: FinanceTransactionType;

  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @IsEnum(FinanceCategory)
  category!: FinanceCategory;

  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsUUID('4')
  salesOrderId?: string;

  @IsOptional()
  @IsUUID('4')
  repairOrderId?: string;

  @IsOptional()
  @IsUUID('4')
  purchaseOrderId?: string;

  @IsOptional()
  @IsUUID('4')
  customerId?: string;

  @IsOptional()
  @IsUUID('4')
  supplierId?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(80)
  referenceCode?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  note?: null | string;
}
