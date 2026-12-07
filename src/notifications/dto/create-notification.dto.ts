import {
  IsUUID,
  Matches,
  IsArray,
  IsObject,
  IsString,
  IsBoolean,
  MaxLength,
  MinLength,
  IsOptional,
  ValidateIf,
  ArrayMaxSize,
  ArrayMinSize,
} from 'class-validator';

import type { Prisma } from '@/generated/prisma/client';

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
  @Matches(/^\/(?![\\/])/, { message: 'url must be a same-origin path' })
  url?: string;

  @IsObject()
  @IsOptional()
  metadata?: Prisma.InputJsonValue;
}
