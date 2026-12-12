import { IsUUID, IsArray, ArrayUnique, ArrayMaxSize, ArrayMinSize } from 'class-validator';

export class AddConversationMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  memberIds: string[];
}
