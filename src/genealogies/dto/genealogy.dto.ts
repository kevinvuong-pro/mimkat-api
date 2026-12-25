import { IsInt, IsEnum, IsUUID, IsString, IsBoolean, MaxLength, IsOptional } from 'class-validator';

import {
  MediaVisibility,
  VerificationStatus,
  GenealogyVisibility,
} from '@/generated/prisma/client';

export class CreateGenealogyDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsString()
  @MaxLength(120)
  slug: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  originPlace?: string;

  @IsOptional()
  @IsString()
  surname?: string;

  @IsOptional()
  @IsEnum(GenealogyVisibility)
  visibility?: GenealogyVisibility;

  @IsOptional()
  @IsUUID()
  defaultRuleSetId?: string;
}

export class UpdateGenealogyDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  originPlace?: string;

  @IsOptional()
  @IsString()
  surname?: string;

  @IsOptional()
  @IsEnum(GenealogyVisibility)
  visibility?: GenealogyVisibility;

  @IsOptional()
  @IsUUID()
  defaultRuleSetId?: string;
}

export class CreateBranchDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @IsOptional()
  @IsUUID()
  parentBranchId?: string;

  @IsOptional()
  @IsUUID()
  headPersonId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  historyNotes?: string;

  @IsOptional()
  @IsInt()
  orderIndex?: number;
}

export class UpdateBranchDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @IsOptional()
  @IsUUID()
  parentBranchId?: string;

  @IsOptional()
  @IsUUID()
  headPersonId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  historyNotes?: string;

  @IsOptional()
  @IsInt()
  orderIndex?: number;
}

export class AddGenealogyPersonDto {
  @IsUUID()
  personId: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsString()
  localName?: string;

  @IsOptional()
  @IsInt()
  generationIndex?: number;

  @IsOptional()
  @IsString()
  branchRole?: string;

  @IsOptional()
  @IsInt()
  birthOrderInFamily?: number;

  @IsOptional()
  @IsBoolean()
  isPatrilineal?: boolean;

  @IsOptional()
  @IsBoolean()
  isPrimaryAncestor?: boolean;

  @IsOptional()
  @IsEnum(MediaVisibility)
  privacyLevel?: MediaVisibility;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  verificationStatus?: VerificationStatus;
}
