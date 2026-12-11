import { IsEmail, IsString, MaxLength, MinLength, IsNotEmpty } from 'class-validator';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_VALIDATION_MESSAGES,
} from '@/common/constants/password.constants';

export class RegisterDto {
  @IsNotEmpty({ message: 'Email is required' })
  @IsEmail({}, { message: 'Invalid email format' })
  email: string;

  @IsNotEmpty({ message: 'Password is required' })
  @IsString({ message: 'Password must be a string' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength })
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.minLength })
  password: string;
}
