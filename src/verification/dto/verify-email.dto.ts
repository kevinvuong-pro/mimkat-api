import { IsString, MaxLength, IsNotEmpty } from 'class-validator';

export class VerifyEmailDto {
  @MaxLength(512)
  @IsNotEmpty({ message: 'Verification token is required' })
  @IsString({ message: 'Verification token must be a string' })
  token: string;
}
