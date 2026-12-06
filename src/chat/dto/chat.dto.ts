import {
  IsUUID,
  Matches,
  IsArray,
  IsString,
  MaxLength,
  MinLength,
  IsOptional,
  ArrayUnique,
} from 'class-validator';

export class CreateDirectConversationDto {
  @IsUUID()
  targetUserId: string;
}

export class CreateGroupConversationDto {
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(100)
  title: string;

  @IsArray()
  @IsOptional()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  memberIds?: string[];
}

export class UpdateGroupConversationDto {
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(100)
  title: string;
}

export class AddConversationMembersDto {
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  memberIds: string[];
}

export class SendChatMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content: string;
}
