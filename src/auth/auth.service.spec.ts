import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';

import { AuthService } from '@/auth/auth.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';

describe('AuthService registration email verification', () => {
  let authService: AuthService;
  const originalRequireEmailVerification = process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION;
  const prisma = {
    user: {
      create: jest.fn(),
      findUnique: jest.fn(),
    },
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
        { useValue: {}, provide: JwtService },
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
});
