import { Matches, IsString, MaxLength, IsOptional, ValidateIf } from 'class-validator';

export class UpdatePermissionDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[a-z][a-z0-9_-]*$/)
  @MaxLength(50)
  resource?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[a-z][a-z0-9_-]*$/)
  @MaxLength(50)
  action?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;
}
