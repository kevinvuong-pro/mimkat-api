import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';

import { sha256Hex } from '@/common/utils';
import { AuthService } from '@/auth/auth.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';

describe('AuthService', () => {
  let authService: AuthService;
  const originalRequireEmailVerification = process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION;
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    user: {
      create: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    session: {
      create: jest.fn(),
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const jwtService = {
    signAsync: jest.fn(),
    verifyAsync: jest.fn(),
  };
  const mailQueueService = {
    enqueueVerificationEmail: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.session.findMany.mockResolvedValue([]);
    prisma.session.create.mockResolvedValue({ id: 'session-new' });
    prisma.$queryRaw.mockResolvedValue([{ id: 'user-1' }]);
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    jwtService.signAsync.mockResolvedValue('signed-jwt-token');
    mailQueueService.enqueueVerificationEmail.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { useValue: prisma, provide: PrismaService },
        { provide: JwtService, useValue: jwtService },
        { provide: MailQueueService, useValue: mailQueueService },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === 'JWT_SECRET'
                ? 'test-jwt-secret-at-least-32-chars-long'
                : key === 'JWT_REFRESH_SECRET'
                  ? 'test-jwt-refresh-secret-at-least-32-chars'
                  : undefined,
          },
        },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    if (originalRequireEmailVerification === undefined) {
      delete process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION;
    } else {
      process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION = originalRequireEmailVerification;
    }
  });

  it('requires email verification by default', async () => {
    delete process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION;

    const result = await authService.register(
      { password: 'password123', email: 'user@example.com' },
      'https://app.example.com',
    );

    expect(result).toEqual({ requiresEmailVerification: true });

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isEmailVerified: false,
          verificationTokenExpiry: expect.any(Date),
          verificationTokenDigest: expect.any(String),
        }),
      }),
    );
    expect(mailQueueService.enqueueVerificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'user@example.com',
        token: expect.any(String),
        frontendUrl: 'https://app.example.com',
      }),
    );
  });

  it('skips email verification when disabled', async () => {
    process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION = 'false';

    const result = await authService.register(
      { password: 'password123', email: 'user@example.com' },
      'https://app.example.com',
    );

    const createdUserData = prisma.user.create.mock.calls[0][0].data;

    expect(result).toEqual({ requiresEmailVerification: false });

    expect(createdUserData.isEmailVerified).toBe(true);
    expect(createdUserData).not.toHaveProperty('verificationTokenDigest');
    expect(createdUserData).not.toHaveProperty('verificationTokenExpiry');
    expect(mailQueueService.enqueueVerificationEmail).not.toHaveBeenCalled();
  });

  it('revokes session when a rotated refresh token is replayed sequentially', async () => {
    const currentHash = await bcrypt.hash(sha256Hex('newer-refresh-token'), 4);
    jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1', sessionId: 'session-1' });
    prisma.session.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      user: { isActive: true },
      refreshTokenHash: currentHash,
      expiresAt: new Date(Date.now() + 60_000),
      absoluteExpiresAt: new Date(Date.now() + 120_000),
    });
    prisma.session.deleteMany.mockResolvedValue({ count: 1 });

    await expect(authService.refreshTokens('old-replayed-refresh-token')).rejects.toThrow(
      new UnauthorizedException('Refresh token reuse detected'),
    );
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { id: 'session-1' } });
  });

  it('revokes current session on logout even when refreshToken is omitted', async () => {
    prisma.session.deleteMany.mockResolvedValue({ count: 1 });

    await authService.logout('user-1', 'session-1');

    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { id: 'session-1' } });
  });

  it('blocks Google OAuth cross-account takeover when email belongs to a different googleId', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce(null) // lookup by googleId
      .mockResolvedValueOnce({
        isActive: true,
        id: 'victim-id',
        isEmailVerified: true,
        email: 'shared@example.com',
        googleId: 'existing-google-id',
      }); // lookup by email

    await expect(
      authService.googleLogin({
        email: 'shared@example.com',
        accessToken: 'google-access',
        googleId: 'attacker-google-id',
      }),
    ).rejects.toThrow(
      new ConflictException('Email is already linked to a different Google account'),
    );
    expect(prisma.session.create).not.toHaveBeenCalled();
  });

  it('wipes password and sessions when linking Google to an unverified pre-registered email', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      googleId: null,
      isActive: true,
      id: 'pre-reg-user',
      password: 'old-hash',
      isEmailVerified: false,
      email: 'user@example.com',
    });
    prisma.user.update.mockResolvedValue({
      isActive: true,
      id: 'pre-reg-user',
      isEmailVerified: true,
      googleId: 'google-123',
      email: 'user@example.com',
    });

    const tokens = await authService.googleLogin({
      firstName: 'Test',
      googleId: 'google-123',
      email: 'user@example.com',
      accessToken: 'google-access',
    });

    expect(tokens).toEqual({
      accessToken: 'signed-jwt-token',
      refreshToken: 'signed-jwt-token',
    });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pre-reg-user' },
        data: expect.objectContaining({
          password: null,
          isEmailVerified: true,
          googleId: 'google-123',
          verificationTokenDigest: null,
          passwordResetTokenDigest: null,
        }),
      }),
    );
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'pre-reg-user' } });
  });

  it('evicts oldest sessions atomically when MAX_CONCURRENT_SESSIONS is reached', async () => {
    const existingSessions = Array.from({ length: 12 }, (_, idx) => ({ id: `sess-${idx}` }));
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      isActive: true,
      isEmailVerified: true,
      googleId: 'google-123',
      email: 'user@example.com',
    });
    prisma.session.findMany.mockResolvedValue(existingSessions);

    await authService.googleLogin({
      googleId: 'google-123',
      email: 'user@example.com',
      accessToken: 'google-access',
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['sess-0'] } },
    });
    expect(prisma.session.create).toHaveBeenCalledTimes(1);
  });
});
