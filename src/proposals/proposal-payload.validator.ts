import {
  IsEnum,
  IsUUID,
  IsArray,
  IsString,
  validate,
  MaxLength,
  IsOptional,
  ValidateIf,
  ArrayMaxSize,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { Transform, instanceToPlain, plainToInstance } from 'class-transformer';

import {
  CreatePersonDto,
  UpdatePersonDto,
  CreateMarriageDto,
  UpdateMarriageDto,
} from '@/genealogies/dto/person.dto';
import {
  assertValidPartialDate,
  assertChronologicalPartialDates,
} from '@/common/utils/partial-date.util';
import { trimOrNull } from '@/common/utils/dto-transforms.util';
import { ProposalType, ParentChildType } from '@/generated/prisma/client';

const MAX_PROPOSAL_PAYLOAD_BYTES = 16_384;
const MAX_JSON_DEPTH = 5;

function assertJsonSizeAndDepth(payload: Record<string, unknown>): void {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new BadRequestException('Proposal payload must be a JSON object');
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    throw new BadRequestException('Proposal payload is not serializable JSON');
  }

  if (Buffer.byteLength(serialized, 'utf8') > MAX_PROPOSAL_PAYLOAD_BYTES) {
    throw new BadRequestException('Proposal payload exceeds maximum allowed size (16KB)');
  }

  const checkDepth = (val: unknown, depth: number): void => {
    if (depth > MAX_JSON_DEPTH) {
      throw new BadRequestException('Proposal payload exceeds maximum nesting depth');
    }
    if (Array.isArray(val)) {
      for (const item of val) checkDepth(item, depth + 1);
    } else if (val && typeof val === 'object') {
      for (const child of Object.values(val)) checkDepth(child, depth + 1);
    }
  };

  checkDepth(payload, 0);
}

export class CreatePersonProposalPayloadDto extends CreatePersonDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsUUID('4', { each: true })
  parentIds?: string[];
}

export class UpdatePersonProposalPayloadDto extends UpdatePersonDto {}

export class AddSpouseProposalPayloadDto extends UpdateMarriageDto {
  @IsOptional()
  @IsUUID('4')
  personId?: string;
}

export class UpdateSpouseProposalPayloadDto extends UpdateMarriageDto {}

export class RemoveSpouseProposalPayloadDto {
  @IsOptional()
  @IsUUID('4')
  marriageId?: string;
}

export class AddParentProposalPayloadDto {
  @IsUUID('4')
  parentId: string;

  @IsOptional()
  @IsUUID('4')
  childId?: string;

  @IsOptional()
  @IsEnum(ParentChildType)
  type?: ParentChildType;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: null | string;
}

export class AddChildProposalPayloadDto {
  @IsUUID('4')
  childId: string;

  @IsOptional()
  @IsUUID('4')
  parentId?: string;

  @IsOptional()
  @IsEnum(ParentChildType)
  type?: ParentChildType;

  @IsOptional()
  @Transform(trimOrNull)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: null | string;
}

export class RemoveRelationshipProposalPayloadDto {
  @IsOptional()
  @IsUUID('4')
  relationshipId?: string;
}

async function validateDtoInstance<T extends object>(
  cls: new () => T,
  raw: Record<string, unknown>,
): Promise<T> {
  const instance = plainToInstance(cls, raw);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  if (errors.length > 0) {
    const firstConstraint = errors
      .flatMap((err) => (err.constraints ? Object.values(err.constraints) : []))
      .find(Boolean);
    throw new BadRequestException(
      firstConstraint ? `Invalid proposal payload: ${firstConstraint}` : 'Invalid proposal payload',
    );
  }

  return instance;
}

export type ValidatedProposalPayload =
  | { dto: CreateMarriageDto; type: typeof ProposalType.ADD_SPOUSE }
  | { dto: CreatePersonProposalPayloadDto; type: typeof ProposalType.CREATE_PERSON }
  | { dto: RemoveSpouseProposalPayloadDto; type: typeof ProposalType.REMOVE_SPOUSE }
  | { dto: UpdatePersonProposalPayloadDto; type: typeof ProposalType.UPDATE_PERSON }
  | { dto: UpdateSpouseProposalPayloadDto; type: typeof ProposalType.UPDATE_SPOUSE }
  | { dto: AddChildProposalPayloadDto; type: typeof ProposalType.ADD_CHILD_RELATIONSHIP }
  | { dto: AddParentProposalPayloadDto; type: typeof ProposalType.ADD_PARENT_RELATIONSHIP }
  | {
      dto: RemoveRelationshipProposalPayloadDto;
      type:
        | typeof ProposalType.REMOVE_CHILD_RELATIONSHIP
        | typeof ProposalType.REMOVE_PARENT_RELATIONSHIP;
    };

function assertValidPersonDates(dto: UpdatePersonDto): void {
  const hasSolarBirth = Boolean(dto.birthYear || dto.birthMonth || dto.birthDay);
  const hasLunarBirth = Boolean(dto.birthLunarYear || dto.birthLunarMonth || dto.birthLunarDay);
  const hasSolarDeath = Boolean(dto.deathYear || dto.deathMonth || dto.deathDay);
  const hasLunarDeath = Boolean(dto.deathLunarYear || dto.deathLunarMonth || dto.deathLunarDay);

  if (dto.isDeceased === false && (hasSolarDeath || hasLunarDeath)) {
    throw new BadRequestException('Cannot set death date for a living person');
  }

  const birthSolar = {
    isLunar: false,
    day: dto.birthDay,
    year: dto.birthYear,
    month: dto.birthMonth,
  };
  const birthLunar = {
    isLunar: true,
    day: dto.birthLunarDay,
    year: dto.birthLunarYear,
    month: dto.birthLunarMonth,
  };
  const deathSolar = {
    isLunar: false,
    day: dto.deathDay,
    year: dto.deathYear,
    month: dto.deathMonth,
  };
  const deathLunar = {
    isLunar: true,
    day: dto.deathLunarDay,
    year: dto.deathLunarYear,
    month: dto.deathLunarMonth,
  };

  if (hasSolarBirth) assertValidPartialDate(birthSolar, 'Birth date');
  if (hasLunarBirth) assertValidPartialDate(birthLunar, 'Lunar birth date');
  if (hasSolarDeath) assertValidPartialDate(deathSolar, 'Death date');
  if (hasLunarDeath) assertValidPartialDate(deathLunar, 'Lunar death date');
  if (hasSolarBirth && hasSolarDeath) {
    assertChronologicalPartialDates(birthSolar, deathSolar, 'Birth date', 'Death date');
  }
  if (hasLunarBirth && hasLunarDeath) {
    assertChronologicalPartialDates(birthLunar, deathLunar, 'Lunar birth date', 'Lunar death date');
  }
}

function assertValidMarriageDates(dto: UpdateMarriageDto): void {
  const startDate = {
    day: dto.startDay,
    year: dto.startYear,
    month: dto.startMonth,
    isLunar: dto.startIsLunar,
  };
  const endDate = {
    day: dto.endDay,
    year: dto.endYear,
    month: dto.endMonth,
    isLunar: dto.endIsLunar,
  };
  assertValidPartialDate(startDate, 'Marriage start date');
  assertValidPartialDate(endDate, 'Marriage end date');
  assertChronologicalPartialDates(startDate, endDate, 'Marriage start date', 'Marriage end date');
}

export async function validateProposalPayload(
  type: ProposalType,
  rawPayload: Record<string, unknown>,
  targetEntityId?: null | string,
): Promise<{ sanitized: Record<string, unknown>; validated: ValidatedProposalPayload }> {
  assertJsonSizeAndDepth(rawPayload);

  switch (type) {
    case ProposalType.CREATE_PERSON: {
      const dto = await validateDtoInstance(CreatePersonProposalPayloadDto, rawPayload);
      assertValidPersonDates(dto);

      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.UPDATE_PERSON: {
      const dto = await validateDtoInstance(UpdatePersonProposalPayloadDto, rawPayload);
      assertValidPersonDates(dto);
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      delete sanitized.expectedVersion;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.ADD_SPOUSE: {
      const partial = await validateDtoInstance(AddSpouseProposalPayloadDto, rawPayload);
      const personId = targetEntityId ?? partial.personId;
      if (!personId) {
        throw new BadRequestException('targetEntityId or payload.personId is required');
      }
      const dto = await validateDtoInstance(CreateMarriageDto, {
        ...rawPayload,
        personId,
      });
      if (dto.spousePersonId && dto.spousePersonId === dto.personId) {
        throw new BadRequestException('A person cannot be married to themselves');
      }
      if (!dto.spousePersonId && !dto.spouseName?.trim()) {
        throw new BadRequestException('Either spousePersonId or spouseName is required');
      }
      assertValidMarriageDates(dto);
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.UPDATE_SPOUSE: {
      const dto = await validateDtoInstance(UpdateSpouseProposalPayloadDto, rawPayload);
      if (dto.spousePersonId === null && dto.spouseName !== undefined && !dto.spouseName?.trim()) {
        throw new BadRequestException('Either spousePersonId or spouseName is required');
      }
      assertValidMarriageDates(dto);
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      delete sanitized.expectedVersion;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.REMOVE_SPOUSE: {
      const dto = await validateDtoInstance(RemoveSpouseProposalPayloadDto, rawPayload);
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.ADD_PARENT_RELATIONSHIP: {
      const dto = await validateDtoInstance(AddParentProposalPayloadDto, rawPayload);
      const childId = targetEntityId ?? dto.childId;
      if (!childId) {
        throw new BadRequestException('targetEntityId or payload.childId is required');
      }
      if (dto.parentId === childId) {
        throw new BadRequestException('A person cannot be their own parent');
      }
      dto.childId = childId;
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.ADD_CHILD_RELATIONSHIP: {
      const dto = await validateDtoInstance(AddChildProposalPayloadDto, rawPayload);
      const parentId = targetEntityId ?? dto.parentId;
      if (!parentId) {
        throw new BadRequestException('targetEntityId or payload.parentId is required');
      }
      if (parentId === dto.childId) {
        throw new BadRequestException('A person cannot be their own parent');
      }
      dto.parentId = parentId;
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      return { sanitized, validated: { dto, type } };
    }

    case ProposalType.REMOVE_PARENT_RELATIONSHIP:
    case ProposalType.REMOVE_CHILD_RELATIONSHIP: {
      const dto = await validateDtoInstance(RemoveRelationshipProposalPayloadDto, rawPayload);
      const sanitized = instanceToPlain(dto, { exposeUnsetFields: false }) as Record<
        string,
        unknown
      >;
      return { sanitized, validated: { dto, type } };
    }

    default:
      throw new BadRequestException(`Unsupported proposal type: ${String(type)}`);
  }
}
