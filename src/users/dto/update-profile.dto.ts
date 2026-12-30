import { Transform } from 'class-transformer';
import { Matches, IsString, MaxLength, MinLength, IsOptional } from 'class-validator';

const RESERVED_USERNAMES_REGEX =
  /^(?!(?:me|api|auth|home|null|admin|audit|roles|users|login|avatar|health|profile|discover|sessions|settings|password|messages|register|undefined|genealogies|permissions|system-audit|notifications|access-control|verify-email|reset-password|forgot-password)$)[a-zA-Z0-9]([._](?![._])|[a-zA-Z0-9]){1,18}[a-zA-Z0-9]$/i;

const emptyStringToNull = ({ value }: { value: unknown }) => (value === '' ? null : value);

export class UpdateProfileDto {
  @IsString()
  @IsOptional()
  @Transform(emptyStringToNull)
  @MaxLength(100, { message: 'Full name must not exceed 100 characters' })
  fullName?: null | string;

  @IsString()
  @IsOptional()
  @Transform(emptyStringToNull)
  @MinLength(10, {
    message: 'Phone number must be at least 10 characters long',
  })
  @MaxLength(20, { message: 'Phone number must not exceed 20 characters' })
  @Matches(/^[0-9+\-\s()]*$/, {
    message: 'Phone number can only contain numbers, +, -, spaces, and parentheses',
  })
  phoneNumber?: null | string;

  @IsString()
  @IsOptional()
  @Transform(emptyStringToNull)
  @MaxLength(20, { message: 'Username must not exceed 20 characters' })
  @MinLength(3, { message: 'Username must be at least 3 characters long' })
  @Matches(RESERVED_USERNAMES_REGEX, {
    message:
      'Username is reserved or invalid. Must start and end with a letter or number, contain only letters, numbers, dots, and underscores, and cannot have consecutive special characters',
  })
  username?: null | string;
}
