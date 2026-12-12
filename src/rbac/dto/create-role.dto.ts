import {
  IsUUID,
  IsArray,
  IsString,
  MaxLength,
  MinLength,
  IsOptional,
  ArrayUnique,
  ArrayMaxSize,
} from 'class-validator';

export class CreateRoleDto {
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  name!: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  permissionIds!: string[];
}
