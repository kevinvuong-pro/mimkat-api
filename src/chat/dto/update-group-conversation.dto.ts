import { Matches, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateGroupConversationDto {
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(100)
  title: string;
}
