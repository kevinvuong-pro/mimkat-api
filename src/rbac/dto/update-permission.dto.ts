import { Matches, IsString, MaxLength, IsOptional, ValidateIf } from 'class-validator';

export class UpdatePermissionDto {
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z][a-z0-9_-]*$/)
  @ValidateIf((_, value) => value !== undefined)
  resource?: string;

  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z][a-z0-9_-]*$/)
  @ValidateIf((_, value) => value !== undefined)
  action?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;
}
