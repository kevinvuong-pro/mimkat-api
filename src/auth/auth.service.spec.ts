import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';

import { sha256Hex } from '@/common/utils';
import { AuthService } from '@/auth/auth.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';

describe('AuthService', () => {
  let authService: AuthService;
  const originalRequireEmailVerification = process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION;
  const prisma = {
    user: {
      create: jest.fn(),
      findUnique: jest.fn(),
    },
    session: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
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
    mailQueueService.enqueueVerificationEmail.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { useValue: prisma, provide: PrismaService },
        { useValue: jwtService, provide: JwtService },
        { provide: MailQueueService, useValue: mailQueueService },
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

    await authService.register(
      { password: 'password123', email: 'user@example.com' },
      'https://app.example.com',
    );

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

    await authService.register(
      { password: 'password123', email: 'user@example.com' },
      'https://app.example.com',
    );

    const createdUserData = prisma.user.create.mock.calls[0][0].data;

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
      refreshTokenHash: currentHash,
      expiresAt: new Date(Date.now() + 60_000),
      absoluteExpiresAt: new Date(Date.now() + 120_000),
      user: { isActive: true },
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
});
