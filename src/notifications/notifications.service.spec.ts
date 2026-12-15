import { Test, TestingModule } from '@nestjs/testing';

import { ChatGateway } from '@/chat/chat.gateway';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { PresenceService } from '@/chat/presence.service';
import { NotificationDeliveryStatus } from '@/generated/prisma/client';
import { ChatEvents, ChatCallOfferEvent } from '@/common/events/chat-events';
import { NotificationsService } from '@/notifications/notifications.service';
import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  const chatGateway = {
    notifyUser: jest.fn(),
  };
  const presence = {
    add: jest.fn(),
    remove: jest.fn(),
    isOnline: jest.fn(() => false),
  };
  const rbacService = {
    hasPermission: jest.fn(),
    filterUserIdsWithPermission: jest.fn(),
  };
  const prisma = {
    $transaction: jest.fn(),
    user: { findMany: jest.fn() },
    fcmToken: {
      update: jest.fn(),
      upsert: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    notificationDelivery: {
      update: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    notification: {
      count: jest.fn(),
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      createManyAndReturn: jest.fn(),
    },
  };
  const firebaseMessaging = {
    send: jest.fn(),
    isConfigured: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    rbacService.hasPermission.mockResolvedValue(true);
    rbacService.filterUserIdsWithPermission.mockImplementation((userIds: string[]) =>
      Promise.resolve(userIds),
    );
    prisma.$transaction.mockImplementation((operation) =>
      Array.isArray(operation) ? Promise.all(operation) : operation(prisma),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { useValue: prisma, provide: PrismaService },
        { useValue: firebaseMessaging, provide: FirebaseMessagingService },
        { provide: ChatGateway, useValue: chatGateway },
        { useValue: presence, provide: PresenceService },
        { provide: RbacService, useValue: rbacService },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('reactivates a registered token and binds it to the authenticated user', async () => {
    prisma.fcmToken.findUnique.mockResolvedValue(null);
    prisma.fcmToken.upsert.mockResolvedValue({ id: 'token-id', platform: 'WEB' });

    await service.registerToken('user-id', 'session-id', {
      platform: 'WEB',
      token: 'firebase-registration-token-value',
    });

    expect(prisma.fcmToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: 'firebase-registration-token-value' },
        create: expect.objectContaining({ userId: 'user-id', sessionId: 'session-id' }),
        update: expect.objectContaining({
          revokedAt: null,
          userId: 'user-id',
          sessionId: 'session-id',
        }),
      }),
    );
  });

  it('cancels pending deliveries when a browser token changes account', async () => {
    prisma.fcmToken.findUnique.mockResolvedValue({ id: 'token-id', userId: 'old-user' });
    prisma.fcmToken.upsert.mockResolvedValue({ id: 'token-id', platform: 'WEB' });
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });

    await service.registerToken('new-user', 'new-session', {
      platform: 'WEB',
      token: 'firebase-registration-token-value',
    });

    expect(prisma.notificationDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: NotificationDeliveryStatus.FAILED,
          lastError: expect.stringContaining('changed account'),
        }),
        where: {
          fcmTokenId: 'token-id',
          status: {
            in: [NotificationDeliveryStatus.PENDING, NotificationDeliveryStatus.PROCESSING],
          },
        },
      }),
    );
    expect(prisma.fcmToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ userId: 'new-user', sessionId: 'new-session' }),
      }),
    );
  });

  it('returns the unread notification count wrapped in an object', async () => {
    prisma.notification.count.mockResolvedValue(4);

    await expect(service.getUnreadNotificationCount('user-a')).resolves.toEqual({
      unreadCount: 4,
    });
    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: { readAt: null, userId: 'user-a' },
    });
  });

  it('does not disclose or update a notification owned by another user', async () => {
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    prisma.notification.findFirst.mockResolvedValue(null);

    await expect(service.markNotificationRead('user-a', 'notification-b')).rejects.toThrow(
      'Notification not found',
    );
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      data: { readAt: expect.any(Date) },
      where: { readAt: null, userId: 'user-a', id: 'notification-b' },
    });
    expect(prisma.notification.findFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: { userId: 'user-a', id: 'notification-b' },
    });
  });

  it('stores notifications for unique active recipients even if push is not configured', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'user-a' }]);
    prisma.fcmToken.findMany.mockResolvedValue([]);
    prisma.notification.createManyAndReturn.mockResolvedValue([
      { userId: 'user-a', id: 'notification-id' },
    ]);
    firebaseMessaging.isConfigured.mockReturnValue(false);

    await expect(
      service.createForUsers('admin-id', {
        body: 'Message',
        title: 'Update',
        type: 'announcement',
        userIds: ['user-a', 'user-a'],
      }),
    ).resolves.toEqual({ created: 1 });

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      select: { id: true },
      where: { isActive: true, id: { in: ['user-a'] } },
    });
    expect(prisma.notification.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ body: 'Message', userId: 'user-a', actorId: 'admin-id' })],
      }),
    );
    expect(prisma.notificationDelivery.createMany).not.toHaveBeenCalled();
    expect(firebaseMessaging.send).not.toHaveBeenCalled();
  });

  it('rejects creating notifications when no users are selected and sendToAll is not enabled', async () => {
    await expect(
      service.createForUsers('admin-id', {
        userIds: [],
        body: 'Message',
        title: 'Update',
        type: 'announcement',
      }),
    ).rejects.toThrow('At least one recipient is required');

    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.fcmToken.findMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('broadcasts to all active users excluding the actor and delivers push to users with valid FCM sessions when sendToAll is true', async () => {
    prisma.user.findMany.mockResolvedValue([
      { id: 'user-a' },
      { id: 'user-b' },
      { id: 'user-no-token' },
    ]);
    prisma.fcmToken.findMany.mockResolvedValue([
      { id: 'token-a', userId: 'user-a' },
      { id: 'token-b', userId: 'user-a' },
      { id: 'token-c', userId: 'user-b' },
    ]);
    prisma.notification.createManyAndReturn.mockResolvedValue([
      { userId: 'user-a', id: 'notification-a' },
      { userId: 'user-b', id: 'notification-b' },
      { id: 'notification-c', userId: 'user-no-token' },
    ]);
    firebaseMessaging.isConfigured.mockReturnValue(false);

    await expect(
      service.createForUsers('admin-id', {
        userIds: [],
        body: 'Message',
        sendToAll: true,
        title: 'Update',
        type: 'announcement',
      }),
    ).resolves.toEqual({ created: 3 });

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      take: 500,
      select: { id: true },
      orderBy: { id: 'asc' },
      where: { isActive: true, id: { not: 'admin-id' } },
    });
    expect(prisma.fcmToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          revokedAt: null,
          user: { isActive: true },
          session: expect.any(Object),
          userId: { in: ['user-a', 'user-b', 'user-no-token'] },
        }),
      }),
    );
    expect(prisma.notification.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({ userId: 'user-a' }),
          expect.objectContaining({ userId: 'user-b' }),
          expect.objectContaining({ userId: 'user-no-token' }),
        ],
      }),
    );
    expect(prisma.notificationDelivery.createMany).toHaveBeenCalledWith({
      data: [
        { fcmTokenId: 'token-a', notificationId: 'notification-a' },
        { fcmTokenId: 'token-b', notificationId: 'notification-a' },
        { fcmTokenId: 'token-c', notificationId: 'notification-b' },
      ],
    });
  });

  it('does not create notifications when broadcasting with no active users', async () => {
    prisma.user.findMany.mockResolvedValue([]);
    prisma.fcmToken.findMany.mockResolvedValue([]);

    await expect(
      service.createForUsers('admin-id', {
        userIds: [],
        body: 'Message',
        sendToAll: true,
        title: 'Update',
        type: 'announcement',
      }),
    ).resolves.toEqual({ created: 0 });

    expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('retries transient FCM failures with a delayed pending status', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });
    prisma.notificationDelivery.findMany.mockResolvedValue([
      {
        attempts: 0,
        id: 'delivery-id',
        fcmTokenId: 'token-id',
        notification: {
          url: null,
          body: null,
          type: 'notice',
          title: 'Update',
          userId: 'user-id',
          id: 'notification-id',
        },
        fcmToken: {
          id: 'token-id',
          revokedAt: null,
          userId: 'user-id',
          user: { isActive: true },
          token: 'registration-token',
          session: {
            expiresAt: new Date(Date.now() + 60_000),
            absoluteExpiresAt: new Date(Date.now() + 60_000),
          },
        },
      },
    ]);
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
          nextAttemptAt: expect.any(Date),
          errorCode: 'messaging/server-unavailable',
          status: NotificationDeliveryStatus.PENDING,
        }),
      }),
    );
  });

  it('revokes an FCM token rejected as invalid by Firebase', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });
    prisma.notificationDelivery.findMany.mockResolvedValue([
      {
        attempts: 0,
        id: 'delivery-id',
        fcmTokenId: 'token-id',
        notification: { type: 'notice', title: 'Update', userId: 'user-id', id: 'notification-id' },
        fcmToken: {
          id: 'token-id',
          revokedAt: null,
          userId: 'user-id',
          user: { isActive: true },
          token: 'registration-token',
          session: {
            expiresAt: new Date(Date.now() + 60_000),
            absoluteExpiresAt: new Date(Date.now() + 60_000),
          },
        },
      },
    ]);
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

  it('sends a high-priority incoming call push notification when a call offer event is emitted', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    prisma.fcmToken.findMany.mockResolvedValue([
      { id: 'token-1', userId: 'peer-id', token: 'peer-fcm-token' },
    ]);
    firebaseMessaging.send.mockResolvedValue('message-id');

    service.onModuleInit();
    try {
      ChatEvents.emit(ChatCallOfferEvent, {
        peerId: 'peer-id',
        callerName: 'Alice',
        callerId: 'caller-id',
        createdAt: new Date(),
        conversationId: 'conv-call-1',
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(rbacService.hasPermission).toHaveBeenCalledWith('peer-id', 'chat', 'call');
      expect(firebaseMessaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'peer-fcm-token',
          notification: {
            title: 'Alice',
            body: 'Incoming video call',
          },
          data: expect.objectContaining({
            type: 'chat_call',
            callerName: 'Alice',
            conversationId: 'conv-call-1',
            url: '/messages?conversation=conv-call-1&incomingCall=1',
          }),
        }),
      );

      // Repeat offer within cooldown window is suppressed to prevent call push bombing
      firebaseMessaging.send.mockClear();
      ChatEvents.emit(ChatCallOfferEvent, {
        peerId: 'peer-id',
        callerName: 'Alice',
        callerId: 'caller-id',
        createdAt: new Date(),
        conversationId: 'conv-call-1',
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(firebaseMessaging.send).not.toHaveBeenCalled();
    } finally {
      service.onModuleDestroy();
    }
  });

  it('delivers incoming call push notification even when peer has another online tab (with cooldown)', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    presence.isOnline.mockReturnValueOnce(true);
    rbacService.hasPermission.mockResolvedValue(true);
    prisma.fcmToken.findMany.mockResolvedValue([
      { id: 'tok-mobile', userId: 'online-peer', token: 'fcm-mobile-token' },
    ]);
    firebaseMessaging.send.mockResolvedValue('projects/mimkat/messages/call-online-1');

    service.onModuleInit();
    try {
      ChatEvents.emit(ChatCallOfferEvent, {
        callerName: 'Alice',
        callerId: 'caller-id',
        createdAt: new Date(),
        peerId: 'online-peer',
        conversationId: 'conv-call-online',
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(prisma.fcmToken.findMany).toHaveBeenCalledTimes(1);
      expect(firebaseMessaging.send).toHaveBeenCalledTimes(1);
    } finally {
      service.onModuleDestroy();
    }
  });

  it('marks pre-revoked token deliveries as INVALID_TOKEN with failedAt and lastError', async () => {
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });
    prisma.notificationDelivery.update.mockResolvedValue({});

    await (
      service as unknown as {
        processDelivery: (loadedDelivery: unknown, dueAt: Date) => Promise<void>;
      }
    ).processDelivery(
      {
        attempts: 0,
        id: 'delivery-1',
        fcmTokenId: 'tok-1',
        notification: {
          url: null,
          title: 'Hi',
          body: 'Body',
          id: 'notif-1',
          userId: 'user-a',
          type: 'announcement',
        },
        fcmToken: {
          id: 'tok-1',
          token: 'fcm-tok',
          userId: 'user-a',
          user: { isActive: true },
          revokedAt: new Date('2026-12-01T00:00:00Z'),
          session: {
            expiresAt: new Date('2026-12-30T00:00:00Z'),
            absoluteExpiresAt: new Date('2026-12-30T00:00:00Z'),
          },
        },
      },
      new Date(),
    );

    expect(prisma.notificationDelivery.update).toHaveBeenCalledWith({
      where: { id: 'delivery-1' },
      data: {
        failedAt: expect.any(Date),
        lastError: 'FCM token has already been revoked',
        status: NotificationDeliveryStatus.INVALID_TOKEN,
      },
    });
  });
});
