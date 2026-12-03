import { Matches, IsString, MaxLength, IsOptional } from 'class-validator';

export class CreatePermissionDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_-]*$/)
  @MaxLength(50)
  resource!: string;

  @IsString()
  @Matches(/^[a-z][a-z0-9_-]*$/)
  @MaxLength(50)
  action!: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;
}
