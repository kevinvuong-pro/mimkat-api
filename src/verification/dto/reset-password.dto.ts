import { IsString, MaxLength, IsNotEmpty } from 'class-validator';

import { IsStrongPassword } from '@/common/decorators';

export class ResetPasswordDto {
  @IsString()
  @MaxLength(512)
  @IsNotEmpty({ message: 'Reset token is required' })
  token: string;

  @IsStrongPassword('Password is required')
  password: string;
}
