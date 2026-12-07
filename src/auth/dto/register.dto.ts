import { IsEmail, IsString, MaxLength, MinLength, IsNotEmpty } from 'class-validator';

export class RegisterDto {
  @IsNotEmpty({ message: 'Email is required' })
  @IsEmail({}, { message: 'Invalid email format' })
  email: string;

  @IsNotEmpty({ message: 'Password is required' })
  @IsString({ message: 'Password must be a string' })
  @MaxLength(72, { message: 'Password must not exceed 72 characters' })
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  password: string;
}
