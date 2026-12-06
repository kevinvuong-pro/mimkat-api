import { Matches, IsString, MaxLength, IsOptional } from 'class-validator';

export class CreatePermissionDto {
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z][a-z0-9_-]*$/)
  resource!: string;

  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z][a-z0-9_-]*$/)
  action!: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;
}
