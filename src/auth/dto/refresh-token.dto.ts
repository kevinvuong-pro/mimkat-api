import { IsString, MaxLength, IsNotEmpty } from 'class-validator';

export class RefreshTokenDto {
  @MaxLength(2048)
  @IsString({ message: 'Refresh token must be a string' })
  @IsNotEmpty({ message: 'Refresh token is required' })
  refreshToken!: string;
}
