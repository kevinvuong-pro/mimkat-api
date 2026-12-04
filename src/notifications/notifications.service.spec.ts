import { Test, TestingModule } from '@nestjs/testing';

import { PrismaService } from '@/prisma/prisma.service';
import { NotificationDeliveryStatus } from '@/generated/prisma/client';
import { NotificationsService } from '@/notifications/notifications.service';
import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  const prisma = {
    fcmToken: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    notification: {
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    notificationDelivery: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const firebaseMessaging = {
    isConfigured: jest.fn(),
    send: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((operation) =>
      Array.isArray(operation) ? Promise.all(operation) : operation(prisma),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: FirebaseMessagingService, useValue: firebaseMessaging },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('reactivates a registered token and binds it to the authenticated user', async () => {
    prisma.fcmToken.findUnique.mockResolvedValue(null);
    prisma.fcmToken.upsert.mockResolvedValue({ id: 'token-id', platform: 'WEB' });

    await service.registerToken('user-id', {
      token: 'firebase-registration-token-value',
      platform: 'WEB',
    });

    expect(prisma.fcmToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: 'firebase-registration-token-value' },
        create: expect.objectContaining({ userId: 'user-id' }),
        update: expect.objectContaining({ userId: 'user-id', revokedAt: null }),
      }),
    );
  });

  it('cancels pending deliveries when a browser token changes account', async () => {
    prisma.fcmToken.findUnique.mockResolvedValue({ id: 'token-id', userId: 'old-user' });
    prisma.fcmToken.upsert.mockResolvedValue({ id: 'token-id', platform: 'WEB' });
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });

    await service.registerToken('new-user', {
      token: 'firebase-registration-token-value',
      platform: 'WEB',
    });

    expect(prisma.notificationDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          fcmTokenId: 'token-id',
          status: {
            in: [NotificationDeliveryStatus.PENDING, NotificationDeliveryStatus.PROCESSING],
          },
        },
        data: expect.objectContaining({
          status: NotificationDeliveryStatus.FAILED,
          lastError: expect.stringContaining('changed account'),
        }),
      }),
    );
    expect(prisma.fcmToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ userId: 'new-user' }) }),
    );
  });

  it('does not disclose or update a notification owned by another user', async () => {
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    prisma.notification.findFirst.mockResolvedValue(null);

    await expect(service.markNotificationRead('user-a', 'notification-b')).rejects.toThrow(
      'Notification not found',
    );
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'notification-b', userId: 'user-a', readAt: null },
      data: { readAt: expect.any(Date) },
    });
    expect(prisma.notification.findFirst).toHaveBeenCalledWith({
      where: { id: 'notification-b', userId: 'user-a' },
      select: { id: true },
    });
  });

  it('stores notifications for unique active recipients even if push is not configured', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'user-a' }]);
    prisma.fcmToken.findMany.mockResolvedValue([]);
    prisma.notification.create.mockResolvedValue({ id: 'notification-id' });
    firebaseMessaging.isConfigured.mockReturnValue(false);

    await expect(
      service.createForUsers('admin-id', {
        userIds: ['user-a', 'user-a'],
        title: 'Update',
        type: 'announcement',
      }),
    ).resolves.toEqual({ created: 1 });

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['user-a'] }, isActive: true },
      select: { id: true },
    });
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-a',
          actorId: 'admin-id',
          deliveries: { create: [] },
        }),
      }),
    );
    expect(firebaseMessaging.send).not.toHaveBeenCalled();
  });

  it('retries transient FCM failures with a delayed pending status', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    prisma.notificationDelivery.findMany.mockResolvedValue([{ id: 'delivery-id' }]);
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });
    prisma.notificationDelivery.findUnique.mockResolvedValue({
      id: 'delivery-id',
      fcmTokenId: 'token-id',
      attempts: 1,
      notification: {
        id: 'notification-id',
        userId: 'user-id',
        title: 'Update',
        body: null,
        type: 'notice',
        url: null,
      },
      fcmToken: {
        id: 'token-id',
        userId: 'user-id',
        token: 'registration-token',
        revokedAt: null,
      },
    });
    firebaseMessaging.send.mockRejectedValue(
      Object.assign(new Error('FCM temporarily unavailable'), {
        code: 'messaging/server-unavailable',
      }),
    );
    prisma.notificationDelivery.update.mockResolvedValue({});

    await service.processDueDeliveries();

    expect(prisma.notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'delivery-id' },
        data: expect.objectContaining({
          status: NotificationDeliveryStatus.PENDING,
          nextAttemptAt: expect.any(Date),
          errorCode: 'messaging/server-unavailable',
        }),
      }),
    );
  });

  it('revokes an FCM token rejected as invalid by Firebase', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    prisma.notificationDelivery.findMany.mockResolvedValue([{ id: 'delivery-id' }]);
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });
    prisma.notificationDelivery.findUnique.mockResolvedValue({
      id: 'delivery-id',
      fcmTokenId: 'token-id',
      attempts: 1,
      notification: { id: 'notification-id', userId: 'user-id', title: 'Update', type: 'notice' },
      fcmToken: { id: 'token-id', userId: 'user-id', token: 'registration-token', revokedAt: null },
    });
    firebaseMessaging.send.mockRejectedValue(
      Object.assign(new Error('Invalid registration token'), {
        code: 'messaging/registration-token-not-registered',
      }),
    );
    prisma.notificationDelivery.update.mockResolvedValue({});
    prisma.fcmToken.update.mockResolvedValue({});

    await service.processDueDeliveries();

    expect(prisma.notificationDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: NotificationDeliveryStatus.INVALID_TOKEN }),
      }),
    );
    expect(prisma.fcmToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'token-id' },
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });
});
