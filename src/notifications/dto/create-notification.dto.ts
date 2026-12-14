import {
  IsUUID,
  IsArray,
  Matches,
  IsObject,
  IsString,
  Validate,
  IsBoolean,
  MaxLength,
  MinLength,
  IsOptional,
  ValidateIf,
  ArrayMaxSize,
  ArrayMinSize,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

import type { Prisma } from '@/generated/prisma/client';

const MAX_METADATA_JSON_BYTES = 4096;

@ValidatorConstraint({ async: false, name: 'maxJsonBytes' })
class MaxMetadataBytesConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    try {
      return Buffer.byteLength(JSON.stringify(value), 'utf8') <= MAX_METADATA_JSON_BYTES;
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return `metadata must not exceed ${MAX_METADATA_JSON_BYTES} bytes`;
  }
}

@ValidatorConstraint({ async: false, name: 'sameOriginPath' })
class SameOriginPathConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value !== 'string' || !/^\/(?![\\/])\S*$/.test(value)) return false;
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code <= 0x1f || code === 0x7f) return false;
    }
    try {
      const parsed = new URL(value, 'http://local.invalid');
      return parsed.origin === 'http://local.invalid' && /^\/(?![\\/])/.test(parsed.pathname);
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return 'url must be a same-origin path';
  }
}

export class CreateNotificationDto {
  @IsBoolean()
  @IsOptional()
  sendToAll?: boolean;

  @ValidateIf((dto: CreateNotificationDto) => !dto.sendToAll)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  userIds?: string[];

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;

  @IsString()
  @Matches(/^[a-z0-9._-]{1,60}$/)
  type!: string;

  @IsString()
  @IsOptional()
  @MaxLength(256)
  @Validate(SameOriginPathConstraint)
  url?: string;

  @IsObject()
  @IsOptional()
  @Validate(MaxMetadataBytesConstraint)
  metadata?: Prisma.InputJsonValue;
}
