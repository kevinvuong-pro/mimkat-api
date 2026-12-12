import { IsUUID } from 'class-validator';

export class CreateDirectConversationDto {
  @IsUUID('4')
  targetUserId: string;
}
