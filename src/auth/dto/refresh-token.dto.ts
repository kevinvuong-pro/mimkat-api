import { IsString, MaxLength, IsOptional } from 'class-validator';

export class RefreshTokenDto {
  @IsOptional()
  @MaxLength(2048)
  @IsString({ message: 'Refresh token must be a string' })
  refreshToken?: string;
}
