import { ConfigService } from '@nestjs/config';
import { Profile } from 'passport-google-oauth20';
import { UnauthorizedException } from '@nestjs/common';

import { GoogleStrategy } from './google.strategy';

describe('GoogleStrategy', () => {
  let strategy: GoogleStrategy;

  beforeEach(() => {
    strategy = new GoogleStrategy({
      get: jest.fn().mockReturnValue('test-config'),
    } as unknown as ConfigService);
  });

  it('rejects a Google profile with an unverified email', () => {
    const profile = {
      id: 'google-id',
      emails: [{ verified: false, value: 'user@example.com' }],
    } as Profile;

    expect(() => strategy.validate('access-token', '', profile, jest.fn())).toThrow(
      UnauthorizedException,
    );
  });

  it('accepts a Google profile with a verified email', () => {
    const profile = {
      id: 'google-id',
      emails: [{ verified: true, value: 'user@example.com' }],
    } as Profile;
    const done = jest.fn();

    strategy.validate('access-token', '', profile, done);

    expect(done).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ googleId: 'google-id', email: 'user@example.com' }),
    );
  });
});
