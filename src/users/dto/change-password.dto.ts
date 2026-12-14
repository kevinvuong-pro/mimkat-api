import { IsString, MaxLength, IsOptional } from 'class-validator';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_VALIDATION_MESSAGES,
} from '@/common/constants/password.constants';
import { IsStrongPassword } from '@/common/decorators';

export class ChangePasswordDto {
  @IsString()
  @IsOptional()
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength })
  currentPassword?: string;

  @IsStrongPassword('New password is required')
  newPassword: string;
}
