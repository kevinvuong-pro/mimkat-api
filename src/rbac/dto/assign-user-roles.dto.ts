import { IsUUID, IsArray, ArrayUnique, ArrayMaxSize } from 'class-validator';

export class AssignUserRolesDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  roleIds!: string[];
}
