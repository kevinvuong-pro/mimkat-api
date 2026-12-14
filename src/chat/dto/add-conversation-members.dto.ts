import { IsUUID, IsArray, ArrayUnique, ArrayMaxSize, ArrayMinSize } from 'class-validator';

export class AddConversationMembersDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  memberIds: string[];
}
