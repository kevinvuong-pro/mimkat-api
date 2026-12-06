import { Test, TestingModule } from '@nestjs/testing';

import { JwtService } from '@nestjs/jwt';
import { AuthService } from '@/auth/auth.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';

describe('AuthService registration email verification', () => {
  let authService: AuthService;
  const originalRequireEmailVerification = process.env.REQUIRE_EMAIL_VERIFICATION_FEATURE;
  const prisma = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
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
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: {} },
        { provide: MailQueueService, useValue: mailQueueService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    if (originalRequireEmailVerification === undefined) {
      delete process.env.REQUIRE_EMAIL_VERIFICATION_FEATURE;
    } else {
      process.env.REQUIRE_EMAIL_VERIFICATION_FEATURE = originalRequireEmailVerification;
    }
  });

  it('requires email verification by default', async () => {
    delete process.env.REQUIRE_EMAIL_VERIFICATION_FEATURE;

    await authService.register(
      { email: 'user@example.com', password: 'password123' },
      'https://app.example.com',
    );

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isEmailVerified: false,
          verificationTokenDigest: expect.any(String),
          verificationTokenExpiry: expect.any(Date),
        }),
      }),
    );
    expect(mailQueueService.enqueueVerificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'user@example.com',
        frontendUrl: 'https://app.example.com',
        token: expect.any(String),
      }),
    );
  });

  it('skips email verification when disabled', async () => {
    process.env.REQUIRE_EMAIL_VERIFICATION_FEATURE = 'false';

    await authService.register(
      { email: 'user@example.com', password: 'password123' },
      'https://app.example.com',
    );

    const createdUserData = prisma.user.create.mock.calls[0][0].data;

    expect(createdUserData.isEmailVerified).toBe(true);
    expect(createdUserData).not.toHaveProperty('verificationTokenDigest');
    expect(createdUserData).not.toHaveProperty('verificationTokenExpiry');
    expect(mailQueueService.enqueueVerificationEmail).not.toHaveBeenCalled();
  });
});
