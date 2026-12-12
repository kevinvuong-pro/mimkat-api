import { BadRequestException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';
import { VerificationService } from '@/verification/verification.service';

describe('VerificationService', () => {
  const prisma = {
    user: {
      update: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
    },
    session: {
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const mailQueueService = {
    enqueuePasswordResetEmail: jest.fn(),
    enqueueVerificationEmail: jest.fn(),
  };
  let service: VerificationService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    service = new VerificationService(
      prisma as unknown as PrismaService,
      mailQueueService as unknown as MailQueueService,
    );
  });

  it('requires isActive: true when verifying an email token', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 1 });

    await service.verifyEmail('valid-token-value');

    expect(prisma.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          isEmailVerified: false,
        }),
      }),
    );
  });

  it('rejects empty or invalid verification tokens', async () => {
    await expect(service.verifyEmail('   ')).rejects.toBeInstanceOf(BadRequestException);

    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.verifyEmail('unknown-token')).rejects.toBeInstanceOf(BadRequestException);
  });
});
