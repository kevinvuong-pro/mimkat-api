import { IsEmail, MaxLength, IsNotEmpty } from 'class-validator';

import { IsStrongPassword } from '@/common/decorators';

export class RegisterDto {
  @IsNotEmpty({ message: 'Email is required' })
  @IsEmail({}, { message: 'Invalid email format' })
  @MaxLength(254, { message: 'Email must be at most 254 characters' })
  email: string;

  @IsStrongPassword('Password is required')
  password: string;
}
