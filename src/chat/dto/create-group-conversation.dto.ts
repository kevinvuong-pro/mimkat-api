import {
  IsUUID,
  IsArray,
  Matches,
  IsString,
  MaxLength,
  MinLength,
  IsOptional,
  ArrayUnique,
  ArrayMaxSize,
} from 'class-validator';

export class CreateGroupConversationDto {
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(100)
  title: string;

  @IsArray()
  @IsOptional()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  memberIds?: string[];
}
