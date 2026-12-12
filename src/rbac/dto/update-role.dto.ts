import {
  IsUUID,
  IsArray,
  IsString,
  MaxLength,
  MinLength,
  IsOptional,
  ValidateIf,
  ArrayUnique,
  ArrayMaxSize,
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
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  permissionIds?: string[];
}
