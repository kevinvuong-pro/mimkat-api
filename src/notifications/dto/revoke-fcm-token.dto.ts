import { IsString, MaxLength, MinLength } from 'class-validator';

export class RevokeFcmTokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  token!: string;
}
