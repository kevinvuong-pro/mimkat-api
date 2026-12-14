import { IsEmail, IsString, MaxLength, IsNotEmpty } from 'class-validator';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_VALIDATION_MESSAGES,
} from '@/common/constants/password.constants';

export class LoginDto {
  @MaxLength(254)
  @IsNotEmpty({ message: 'Email is required' })
  @IsEmail({}, { message: 'Invalid email format' })
  email: string;

  @IsNotEmpty({ message: 'Password is required' })
  @IsString({ message: 'Password must be a string' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength })
  password: string;
}
