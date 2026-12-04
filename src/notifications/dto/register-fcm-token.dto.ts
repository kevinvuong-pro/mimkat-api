import { IsEnum, IsString, MaxLength, MinLength, IsOptional } from 'class-validator';

import { PushPlatform } from '@/generated/prisma/client';

export class RegisterFcmTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token!: string;

  @IsEnum(PushPlatform)
  platform!: PushPlatform;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  deviceName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  deviceType?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1024)
  userAgent?: string;
}
