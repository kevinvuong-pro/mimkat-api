import {
  IsArray,
  IsString,
  MaxLength,
  MinLength,
  IsOptional,
  ValidateIf,
  ArrayUnique,
} from 'class-validator';

export class UpdateRoleDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissionIds?: string[];
}
