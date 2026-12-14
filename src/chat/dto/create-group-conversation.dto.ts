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
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  memberIds?: string[];
}
