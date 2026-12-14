import { Matches, IsString, MaxLength, MinLength, IsNotEmpty } from 'class-validator';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_COMPLEXITY_REGEX,
  PASSWORD_VALIDATION_MESSAGES,
} from '@/common/constants/password.constants';

export class ResetPasswordDto {
  @IsString()
  @MaxLength(512)
  @IsNotEmpty({ message: 'Reset token is required' })
  token: string;

  @IsString()
  @IsNotEmpty({ message: 'Password is required' })
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.minLength })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength })
  @Matches(PASSWORD_COMPLEXITY_REGEX, {
    message: PASSWORD_VALIDATION_MESSAGES.complexity,
  })
  password: string;
}
