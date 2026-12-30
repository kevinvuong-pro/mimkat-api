import { PrismaService } from '@/prisma/prisma.service';
import { CleanupService } from '@/tasks/cleanup.service';
import { NotificationDeliveryStatus } from '@/generated/prisma/client';

describe('CleanupService', () => {
  const prisma = {
    session: { deleteMany: jest.fn() },
    fcmToken: { deleteMany: jest.fn() },
    notificationDelivery: { deleteMany: jest.fn() },
    user: { deleteMany: jest.fn(), updateMany: jest.fn() },
  };
  let service: CleanupService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.deleteMany.mockResolvedValue({ count: 2 });
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
    prisma.session.deleteMany.mockResolvedValue({ count: 3 });
    prisma.fcmToken.deleteMany.mockResolvedValue({ count: 4 });
    prisma.notificationDelivery.deleteMany.mockResolvedValue({ count: 5 });
    service = new CleanupService(prisma as unknown as PrismaService);
  });

  it('prunes unverified accounts, expired tokens, expired sessions, and aged push artifacts', async () => {
    await service.cleanupUnverifiedAccounts();
    await service.cleanupExpiredTokens();
    await service.cleanupExpiredSessions();
    await service.cleanupNotificationArtifacts();

    expect(prisma.user.deleteMany).toHaveBeenCalledWith({
      where: {
        isEmailVerified: false,
        ownedGenealogies: { none: {} },
        createdAt: { lt: expect.any(Date) },
      },
    });
    expect(prisma.user.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.notificationDelivery.deleteMany).toHaveBeenCalledWith({
      where: {
        updatedAt: { lt: expect.any(Date) },
        status: {
          in: [
            NotificationDeliveryStatus.ACCEPTED,
            NotificationDeliveryStatus.FAILED,
            NotificationDeliveryStatus.INVALID_TOKEN,
          ],
        },
      },
    });
    expect(prisma.fcmToken.deleteMany).toHaveBeenCalledWith({
      where: { revokedAt: { lt: expect.any(Date) } },
    });
  });
});
