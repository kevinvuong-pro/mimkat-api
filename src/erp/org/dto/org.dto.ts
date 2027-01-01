import {
  Max,
  Min,
  IsEnum,
  IsUUID,
  IsNumber,
  IsString,
  IsBoolean,
  MaxLength,
  IsOptional,
  IsDateString,
} from 'class-validator';
import { Transform } from 'class-transformer';

import { ApprovalModule } from '@/generated/prisma/client';
import { trimOrNull, trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';

export class CreateDepartmentDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  managerId?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateDepartmentDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  code?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  managerId?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateEmployeeDto {
  @IsUUID('4')
  userId!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  employeeCode?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  departmentId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  position?: null | string;

  @IsOptional()
  @IsDateString()
  hireDate?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateEmployeeDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  employeeCode?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsUUID('4')
  departmentId?: null | string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  position?: null | string;

  @IsOptional()
  @IsDateString()
  hireDate?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateApprovalRuleDto {
  @Transform(trimString)
  @IsString()
  @MaxLength(50)
  code!: string;

  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name!: string;

  @IsEnum(ApprovalModule)
  module!: ApprovalModule;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  thresholdPercent?: null | number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  thresholdAmount?: null | number;

  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  requiredRoleName!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateApprovalRuleDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  thresholdPercent?: null | number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  thresholdAmount?: null | number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  requiredRoleName?: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(500)
  description?: null | string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
