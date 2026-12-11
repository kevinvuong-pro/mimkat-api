import { Matches, IsString, MaxLength, MinLength, IsNotEmpty, IsOptional } from 'class-validator';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_COMPLEXITY_REGEX,
  PASSWORD_VALIDATION_MESSAGES,
} from '@/common/constants/password.constants';

export class ChangePasswordDto {
  @IsString()
  @IsOptional()
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength })
  currentPassword?: string;

  @IsString()
  @IsNotEmpty({ message: 'New password is required' })
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.minLength })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength })
  @Matches(PASSWORD_COMPLEXITY_REGEX, {
    message: PASSWORD_VALIDATION_MESSAGES.complexity,
  })
  newPassword: string;
}
