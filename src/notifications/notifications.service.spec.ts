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
    publishNotification: jest.fn(),
    publishMessageNew: jest.fn(),
    publishConversationNew: jest.fn(),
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
      createManyAndReturn: jest.fn(),
    },
    notificationDelivery: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      createMany: jest.fn(),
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
        { provide: PrismaService, useValue: prisma },
        { provide: FirebaseMessagingService, useValue: firebaseMessaging },
        { provide: ChatGateway, useValue: chatGateway },
        { provide: PresenceService, useValue: presence },
        { provide: RbacService, useValue: rbacService },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('reactivates a registered token and binds it to the authenticated user', async () => {
    prisma.fcmToken.findUnique.mockResolvedValue(null);
    prisma.fcmToken.upsert.mockResolvedValue({ id: 'token-id', platform: 'WEB' });

    await service.registerToken('user-id', 'session-id', {
      token: 'firebase-registration-token-value',
      platform: 'WEB',
    });

    expect(prisma.fcmToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: 'firebase-registration-token-value' },
        create: expect.objectContaining({ userId: 'user-id', sessionId: 'session-id' }),
        update: expect.objectContaining({
          userId: 'user-id',
          sessionId: 'session-id',
          revokedAt: null,
        }),
      }),
    );
  });

  it('cancels pending deliveries when a browser token changes account', async () => {
    prisma.fcmToken.findUnique.mockResolvedValue({ id: 'token-id', userId: 'old-user' });
    prisma.fcmToken.upsert.mockResolvedValue({ id: 'token-id', platform: 'WEB' });
    prisma.notificationDelivery.updateMany.mockResolvedValue({ count: 1 });

    await service.registerToken('new-user', 'new-session', {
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
      where: { userId: 'user-a', readAt: null },
    });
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
    prisma.notification.createManyAndReturn.mockResolvedValue([
      { id: 'notification-id', userId: 'user-a' },
    ]);
    firebaseMessaging.isConfigured.mockReturnValue(false);

    await expect(
      service.createForUsers('admin-id', {
        userIds: ['user-a', 'user-a'],
        title: 'Update',
        body: 'Message',
        type: 'announcement',
      }),
    ).resolves.toEqual({ created: 1 });

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['user-a'] }, isActive: true },
      select: { id: true },
    });
    expect(prisma.notification.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ userId: 'user-a', actorId: 'admin-id', body: 'Message' })],
      }),
    );
    expect(prisma.notificationDelivery.createMany).not.toHaveBeenCalled();
    expect(firebaseMessaging.send).not.toHaveBeenCalled();
  });

  it('rejects creating notifications when no users are selected and sendToAll is not enabled', async () => {
    await expect(
      service.createForUsers('admin-id', {
        userIds: [],
        title: 'Update',
        body: 'Message',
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
      { id: 'notification-a', userId: 'user-a' },
      { id: 'notification-b', userId: 'user-b' },
      { id: 'notification-c', userId: 'user-no-token' },
    ]);
    firebaseMessaging.isConfigured.mockReturnValue(false);

    await expect(
      service.createForUsers('admin-id', {
        sendToAll: true,
        userIds: [],
        title: 'Update',
        body: 'Message',
        type: 'announcement',
      }),
    ).resolves.toEqual({ created: 3 });

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { isActive: true, id: { not: 'admin-id' } },
      select: { id: true },
    });
    expect(prisma.fcmToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          revokedAt: null,
          userId: { not: 'admin-id' },
          user: { isActive: true },
          session: expect.any(Object),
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
        { notificationId: 'notification-a', fcmTokenId: 'token-a' },
        { notificationId: 'notification-a', fcmTokenId: 'token-b' },
        { notificationId: 'notification-b', fcmTokenId: 'token-c' },
      ],
    });
  });

  it('does not create notifications when broadcasting with no active users', async () => {
    prisma.user.findMany.mockResolvedValue([]);
    prisma.fcmToken.findMany.mockResolvedValue([]);

    await expect(
      service.createForUsers('admin-id', {
        sendToAll: true,
        userIds: [],
        title: 'Update',
        body: 'Message',
        type: 'announcement',
      }),
    ).resolves.toEqual({ created: 0 });

    expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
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
        user: { isActive: true },
        session: {
          expiresAt: new Date(Date.now() + 60_000),
          absoluteExpiresAt: new Date(Date.now() + 60_000),
        },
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
      fcmToken: {
        id: 'token-id',
        userId: 'user-id',
        token: 'registration-token',
        revokedAt: null,
        user: { isActive: true },
        session: {
          expiresAt: new Date(Date.now() + 60_000),
          absoluteExpiresAt: new Date(Date.now() + 60_000),
        },
      },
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

  it('sends a high-priority incoming call push notification when a call offer event is emitted', async () => {
    firebaseMessaging.isConfigured.mockReturnValue(true);
    prisma.fcmToken.findMany.mockResolvedValue([
      { id: 'token-1', token: 'peer-fcm-token', userId: 'peer-id' },
    ]);
    firebaseMessaging.send.mockResolvedValue('message-id');

    service.onModuleInit();
    try {
      ChatEvents.emit(ChatCallOfferEvent, {
        conversationId: 'conv-call-1',
        callerId: 'caller-id',
        callerName: 'Alice',
        peerId: 'peer-id',
        createdAt: new Date(),
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(rbacService.hasPermission).toHaveBeenCalledWith('peer-id', 'chat', 'call');
      expect(firebaseMessaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'peer-fcm-token',
          data: expect.objectContaining({
            type: 'chat_call',
            conversationId: 'conv-call-1',
            callerName: 'Alice',
            url: '/messages?conversation=conv-call-1&incomingCall=1',
          }),
          notification: {
            title: 'Alice',
            body: 'Incoming video call',
          },
        }),
      );
    } finally {
      service.onModuleDestroy();
    }
  });
});
