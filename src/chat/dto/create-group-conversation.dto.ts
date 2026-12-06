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
