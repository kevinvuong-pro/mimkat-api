import { IsUUID, IsArray, ArrayUnique } from 'class-validator';

export class AddConversationMembersDto {
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  memberIds: string[];
}
