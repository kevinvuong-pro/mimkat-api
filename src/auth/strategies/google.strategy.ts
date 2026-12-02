import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Profile, Strategy, VerifyCallback } from 'passport-google-oauth20';
import { Injectable, BadRequestException, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(private configService: ConfigService) {
    super({
      scope: ['email', 'profile'],
      clientID: configService.get<string>('GOOGLE_CLIENT_ID') || '',
      callbackURL: configService.get<string>('GOOGLE_CALLBACK_URL') || '',
      clientSecret: configService.get<string>('GOOGLE_CLIENT_SECRET') || '',
    });
  }

  validate(accessToken: string, refreshToken: string, profile: Profile, done: VerifyCallback) {
    if (!profile) {
      throw new BadRequestException('Google did not return a user profile');
    }

    const { id, name, emails, photos } = profile;
    const emailProfile = emails?.[0];
    const email = emailProfile?.value;

    if (!id || !email) {
      throw new BadRequestException('Google account did not provide a usable profile');
    }

    if (!emailProfile.verified) {
      throw new UnauthorizedException('Google email address is not verified');
    }

    const user = {
      email,
      accessToken,
      googleId: id,
      refreshToken,
      avatar: photos?.[0]?.value,
      firstName: name?.givenName,
      lastName: name?.familyName,
    };

    done(null, user);
  }
}
