import { applyDecorators } from '@nestjs/common';
import { Matches, IsString, MaxLength, MinLength, IsNotEmpty } from 'class-validator';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_COMPLEXITY_REGEX,
  PASSWORD_VALIDATION_MESSAGES,
} from '@/common/constants/password.constants';

export function IsStrongPassword(requiredMessage = 'Password is required') {
  return applyDecorators(
    IsString({ message: 'Password must be a string' }),
    IsNotEmpty({ message: requiredMessage }),
    MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.minLength }),
    MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_VALIDATION_MESSAGES.maxLength }),
    Matches(PASSWORD_COMPLEXITY_REGEX, { message: PASSWORD_VALIDATION_MESSAGES.complexity }),
  );
}
