import { IsUUID, IsArray, ArrayUnique, ArrayMaxSize } from 'class-validator';

export class AssignUserRolesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  roleIds!: string[];
}
