import {
  Logger,
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import {
  ChatEvents,
  ChatCallOfferEvent,
  ChatMessageSentEvent,
  type ChatCallOfferPayload,
  type ChatMessageSentPayload,
} from '@/common/events/chat-events';
import { ChatGateway } from '@/chat/chat.gateway';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { PresenceService } from '@/chat/presence.service';
import { RegisterFcmTokenDto } from '@/notifications/dto/register-fcm-token.dto';
import { type Prisma, NotificationDeliveryStatus } from '@/generated/prisma/client';
import { CreateNotificationDto } from '@/notifications/dto/create-notification.dto';
import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const MAX_BATCHES_PER_RUN = 20;
const MAX_DELIVERY_ATTEMPTS = 5;
const DELIVERY_BATCH_SIZE = 100;
const DELIVERY_CONCURRENCY = 10;
const BROADCAST_CHUNK_SIZE = 500;
const CALL_PUSH_COOLDOWN_MS = 15_000;
const INVALID_FCM_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private isProcessingDeliveries = false;
  private rerunDeliveriesRequested = false;
  private readonly callPushCooldowns = new Map<string, number>();
  private readonly onChatMessageSent = (event: ChatMessageSentPayload) => {
    void this.handleChatMessageSent(event).catch((error: unknown) => {
      this.logger.error('Failed to process chat push notification', error);
    });
  };
  private readonly onChatCallOffer = (event: ChatCallOfferPayload) => {
    void this.handleChatCallOffer(event).catch((error: unknown) => {
      this.logger.error('Failed to process incoming call push notification', error);
    });
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly chatGateway: ChatGateway,
    private readonly rbacService: RbacService,
    private readonly presence: PresenceService,
    private readonly firebaseMessaging: FirebaseMessagingService,
  ) {}

  onModuleInit() {
    ChatEvents.on(ChatMessageSentEvent, this.onChatMessageSent);
    ChatEvents.on(ChatCallOfferEvent, this.onChatCallOffer);
  }

  onModuleDestroy() {
    ChatEvents.off(ChatMessageSentEvent, this.onChatMessageSent);
    ChatEvents.off(ChatCallOfferEvent, this.onChatCallOffer);
    this.callPushCooldowns.clear();
  }

  private async handleChatMessageSent(payload: ChatMessageSentPayload) {
    if (!this.firebaseMessaging.isConfigured()) return;

    const { senderId, memberIds, messageId, conversationId } = payload;
    // Neu nguoi nhan dang online thi socket se day realtime, khong can push.
    const offlineMemberIds = memberIds.filter(
      (userId) => userId !== senderId && !this.presence.isOnline(userId),
    );
    if (!offlineMemberIds.length) return;

    const [message, recipientIds] = await Promise.all([
      this.prisma.chatMessage.findUnique({
        where: { id: messageId },
        include: { sender: { select: { id: true, fullName: true, username: true } } },
      }),
      this.rbacService.filterUserIdsWithPermission(offlineMemberIds, 'chat', 'read'),
    ]);
    if (!message || !recipientIds.length) return;

    const senderName = message.sender.fullName || message.sender.username || 'User';
    const preview =
      message.content.length > 200 ? message.content.slice(0, 200) + '...' : message.content;

    const tokens = await this.prisma.fcmToken.findMany({
      select: { id: true, token: true, userId: true },
      where: this.buildActiveFcmTokenWhere({ in: recipientIds }),
    });
    if (!tokens.length) return;

    await this.sendPushToTokens(
      tokens,
      (token) => ({
        token,
        notification: {
          body: preview,
          title: senderName,
        },
        data: {
          type: 'chat',
          conversationId,
          url: `/messages?conversation=${conversationId}`,
        },
      }),
      'Failed to send chat push notification to user ',
    );
  }

  private async handleChatCallOffer(payload: ChatCallOfferPayload) {
    if (!this.firebaseMessaging.isConfigured()) return;

    const { peerId, callerId, callerName, conversationId } = payload;

    const nowMs = Date.now();
    const cooldownKey = `${callerId}:${conversationId}`;
    const cooldownUntil = this.callPushCooldowns.get(cooldownKey);
    if (cooldownUntil && cooldownUntil > nowMs) return;

    if (this.callPushCooldowns.size >= 1000) {
      for (const [key, expiresAt] of this.callPushCooldowns.entries()) {
        if (expiresAt <= nowMs) this.callPushCooldowns.delete(key);
      }
    }
    this.callPushCooldowns.set(cooldownKey, nowMs + CALL_PUSH_COOLDOWN_MS);

    if (!(await this.rbacService.hasPermission(peerId, 'chat', 'call'))) return;

    const tokens = await this.prisma.fcmToken.findMany({
      where: this.buildActiveFcmTokenWhere(peerId),
      select: { id: true, token: true, userId: true },
    });
    if (!tokens.length) return;

    const apnsExpiration = String(Math.floor(Date.now() / 1000) + 60);

    await this.sendPushToTokens(
      tokens,
      (token) => ({
        token,
        android: {
          ttl: 60_000,
          priority: 'high',
        },
        notification: {
          title: callerName,
          body: 'Incoming video call',
        },
        webpush: {
          headers: {
            TTL: '60',
            Urgency: 'high',
          },
        },
        apns: {
          headers: {
            'apns-priority': '10',
            'apns-expiration': apnsExpiration,
          },
        },
        data: {
          callerName,
          conversationId,
          type: 'chat_call',
          url: `/messages?conversation=${conversationId}&incomingCall=1`,
        },
      }),
      'Failed to send incoming call push notification to user ',
    );
  }

  private buildActiveFcmTokenWhere(
    userId: Prisma.FcmTokenWhereInput['userId'],
    now = new Date(),
  ): Prisma.FcmTokenWhereInput {
    return {
      userId,
      revokedAt: null,
      user: { isActive: true },
      session: {
        is: {
          expiresAt: { gt: now },
          absoluteExpiresAt: { gt: now },
        },
      },
    };
  }

  private isInvalidFcmTokenError(errorCode?: null | string): boolean {
    return Boolean(errorCode && INVALID_FCM_TOKEN_ERROR_CODES.has(errorCode));
  }

  private async sendPushToTokens(
    tokens: { id: string; token: string; userId: string }[],
    buildMessage: (token: string) => Parameters<FirebaseMessagingService['send']>[0],
    logPrefix: string,
  ) {
    const invalidTokenIds: string[] = [];

    for (let i = 0; i < tokens.length; i += DELIVERY_CONCURRENCY) {
      const chunk = tokens.slice(i, i + DELIVERY_CONCURRENCY);
      await Promise.allSettled(
        chunk.map(async ({ token, userId, id: tokenId }) => {
          try {
            await this.firebaseMessaging.send(buildMessage(token));
          } catch (error) {
            if (this.isInvalidFcmTokenError(this.getErrorCode(error))) {
              invalidTokenIds.push(tokenId);
            }
            this.logger.warn(`${logPrefix}${userId}: ${this.getErrorMessage(error, token)}`);
          }
        }),
      );
    }

    if (invalidTokenIds.length) {
      await this.prisma.fcmToken
        .updateMany({
          data: { revokedAt: new Date() },
          where: { id: { in: invalidTokenIds } },
        })
        .catch((error: unknown) => {
          this.logger.error('Failed to revoke invalid FCM tokens', error);
        });
    }
  }

  async registerToken(userId: string, sessionId: string, dto: RegisterFcmTokenDto) {
    const now = new Date();
    const tokenData = {
      userId,
      sessionId,
      lastUsedAt: now,
      revokedAt: null,
      platform: dto.platform,
      userAgent: dto.userAgent,
      deviceName: dto.deviceName,
      deviceType: dto.deviceType,
    };

    return this.prisma.$transaction(async (transaction) => {
      const existingToken = await transaction.fcmToken.findUnique({
        where: { token: dto.token },
        select: { id: true, userId: true },
      });

      if (existingToken && existingToken.userId !== userId) {
        await transaction.notificationDelivery.updateMany({
          where: {
            fcmTokenId: existingToken.id,
            status: {
              in: [NotificationDeliveryStatus.PENDING, NotificationDeliveryStatus.PROCESSING],
            },
          },
          data: {
            failedAt: now,
            nextAttemptAt: null,
            status: NotificationDeliveryStatus.FAILED,
            lastError: 'Delivery cancelled because the browser token changed account',
          },
        });
      }

      return transaction.fcmToken.upsert({
        update: tokenData,
        where: { token: dto.token },
        create: { ...tokenData, token: dto.token },
        select: { id: true, platform: true, createdAt: true },
      });
    });
  }

  async revokeToken(userId: string, token: string) {
    const result = await this.prisma.fcmToken.updateMany({
      data: { revokedAt: new Date() },
      where: { token, userId, revokedAt: null },
    });

    return { revoked: result.count > 0 };
  }

  async listNotifications(
    userId: string,
    { page, skip, limit }: PaginationParams,
    unreadOnly = false,
  ) {
    const where: Prisma.NotificationWhereInput = unreadOnly ? { userId, readAt: null } : { userId };
    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({
        skip,
        where,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          url: true,
          body: true,
          type: true,
          title: true,
          readAt: true,
          metadata: true,
          createdAt: true,
        },
      }),
      this.prisma.notification.count({ where }),
    ]);

    return createPaginatedData(notifications, total, page, limit);
  }

  async getUnreadNotificationCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, readAt: null },
    });

    return { unreadCount };
  }

  async markNotificationRead(userId: string, notificationId: string) {
    const result = await this.prisma.notification.updateMany({
      data: { readAt: new Date() },
      where: { userId, readAt: null, id: notificationId },
    });

    if (!result.count) {
      const notificationExists = await this.prisma.notification.findFirst({
        select: { id: true },
        where: { userId, id: notificationId },
      });
      if (!notificationExists) throw new NotFoundException('Notification not found');
    }

    return { read: true, id: notificationId };
  }

  private async createChunkForUserIds(
    actorId: string,
    chunkIds: string[],
    dto: CreateNotificationDto,
  ): Promise<number> {
    const allowedChunkIds = await this.rbacService.filterUserIdsWithPermission(
      chunkIds,
      'notifications',
      'read',
    );
    if (!allowedChunkIds.length) return 0;

    const tokens = await this.prisma.fcmToken.findMany({
      select: { id: true, userId: true },
      where: this.buildActiveFcmTokenWhere({ in: allowedChunkIds }),
    });

    const tokensByUser = new Map<string, { id: string }[]>();
    for (const token of tokens) {
      const userTokens = tokensByUser.get(token.userId) ?? [];
      userTokens.push({ id: token.id });
      tokensByUser.set(token.userId, userTokens);
    }

    const records = await this.prisma.$transaction(async (transaction) => {
      const notifications = await transaction.notification.createManyAndReturn({
        select: {
          id: true,
          url: true,
          body: true,
          type: true,
          title: true,
          userId: true,
          createdAt: true,
        },
        data: allowedChunkIds.map((userId) => ({
          userId,
          actorId,
          url: dto.url,
          body: dto.body,
          type: dto.type,
          title: dto.title,
          metadata: dto.metadata,
        })),
      });
      const deliveries = notifications.flatMap(({ userId, id: notificationId }) =>
        (tokensByUser.get(userId) ?? []).map(({ id: fcmTokenId }) => ({
          fcmTokenId,
          notificationId,
        })),
      );
      if (deliveries.length) {
        await transaction.notificationDelivery.createMany({ data: deliveries });
      }

      return notifications;
    });

    for (const notification of records) {
      this.chatGateway.notifyUser(notification.userId, 'notification:new', {
        id: notification.id,
        url: notification.url,
        body: notification.body,
        type: notification.type,
        title: notification.title,
        createdAt: notification.createdAt,
      });
    }

    return records.length;
  }

  async createForUsers(actorId: string, dto: CreateNotificationDto) {
    const sendToAll = Boolean(dto.sendToAll);
    const userIds = sendToAll ? [] : [...new Set(dto.userIds ?? [])];

    if (!sendToAll && !userIds.length) {
      throw new BadRequestException('At least one recipient is required');
    }

    let totalCreated = 0;

    if (sendToAll) {
      let cursorId: string | undefined;
      while (true) {
        const batch = await this.prisma.user.findMany({
          select: { id: true },
          orderBy: { id: 'asc' },
          take: BROADCAST_CHUNK_SIZE,
          where: { isActive: true, id: { not: actorId } },
          ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
        });
        if (!batch.length) break;

        totalCreated += await this.createChunkForUserIds(
          actorId,
          batch.map(({ id }) => id),
          dto,
        );

        if (batch.length < BROADCAST_CHUNK_SIZE) break;
        cursorId = batch[batch.length - 1].id;
      }
    } else {
      const recipients = await this.prisma.user.findMany({
        select: { id: true },
        where: { isActive: true, id: { in: userIds } },
      });
      if (recipients.length !== userIds.length) {
        throw new NotFoundException('One or more active users were not found');
      }

      for (let i = 0; i < recipients.length; i += BROADCAST_CHUNK_SIZE) {
        const chunkIds = recipients.slice(i, i + BROADCAST_CHUNK_SIZE).map(({ id }) => id);
        totalCreated += await this.createChunkForUserIds(actorId, chunkIds, dto);
      }
    }

    if (totalCreated > 0) {
      void this.processDueDeliveries().catch((error: unknown) => {
        this.logger.error('Failed to start notification delivery processing', error);
      });
    }

    return { created: totalCreated };
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processScheduledDeliveries() {
    try {
      await this.processDueDeliveries();
    } catch (error) {
      this.logger.error('Failed to process pending notification deliveries', error);
    }
  }

  async processDueDeliveries() {
    if (!this.firebaseMessaging.isConfigured()) return;
    if (this.isProcessingDeliveries) {
      this.rerunDeliveriesRequested = true;
      return;
    }

    this.isProcessingDeliveries = true;
    try {
      do {
        this.rerunDeliveriesRequested = false;
        await this.runDueDeliveriesCycle();
      } while (this.rerunDeliveriesRequested);
    } finally {
      this.isProcessingDeliveries = false;
    }
  }

  private async runDueDeliveriesCycle() {
    const now = new Date();
    const staleProcessingBefore = new Date(now.getTime() - 5 * 60_000);
    await Promise.all([
      this.prisma.notificationDelivery.updateMany({
        data: {
          nextAttemptAt: now,
          status: NotificationDeliveryStatus.PENDING,
          lastError: 'Delivery worker stopped before recording a result',
        },
        where: {
          attempts: { lt: MAX_DELIVERY_ATTEMPTS },
          updatedAt: { lt: staleProcessingBefore },
          status: NotificationDeliveryStatus.PROCESSING,
        },
      }),
      this.prisma.notificationDelivery.updateMany({
        data: {
          failedAt: now,
          status: NotificationDeliveryStatus.FAILED,
          lastError: 'Delivery worker stopped after the final attempt',
        },
        where: {
          attempts: { gte: MAX_DELIVERY_ATTEMPTS },
          updatedAt: { lt: staleProcessingBefore },
          status: NotificationDeliveryStatus.PROCESSING,
        },
      }),
    ]);

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
      const dueDeliveries = await this.prisma.notificationDelivery.findMany({
        take: DELIVERY_BATCH_SIZE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        where: {
          attempts: { lt: MAX_DELIVERY_ATTEMPTS },
          status: NotificationDeliveryStatus.PENDING,
          OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
        },
        include: {
          notification: true,
          fcmToken: {
            include: {
              user: { select: { isActive: true } },
              session: { select: { expiresAt: true, absoluteExpiresAt: true } },
            },
          },
        },
      });

      for (let i = 0; i < dueDeliveries.length; i += DELIVERY_CONCURRENCY) {
        const chunk = dueDeliveries.slice(i, i + DELIVERY_CONCURRENCY);
        await Promise.allSettled(chunk.map((delivery) => this.processDelivery(delivery, now)));
      }

      if (dueDeliveries.length < DELIVERY_BATCH_SIZE) break;
    }
  }

  private async processDelivery(
    loadedDelivery: {
      id: string;
      attempts: number;
      fcmTokenId: string;
      notification: {
        id: string;
        type: string;
        title: string;
        userId: string;
        url: null | string;
        body: null | string;
      };
      fcmToken: {
        id: string;
        token: string;
        userId: string;
        revokedAt: Date | null;
        user: null | { isActive: boolean };
        session: null | { expiresAt: Date; absoluteExpiresAt: Date };
      };
    },
    dueAt: Date,
  ) {
    const deliveryId = loadedDelivery.id;
    const claimed = await this.prisma.notificationDelivery.updateMany({
      data: {
        attempts: { increment: 1 },
        status: NotificationDeliveryStatus.PROCESSING,
      },
      where: {
        id: deliveryId,
        attempts: { lt: MAX_DELIVERY_ATTEMPTS },
        status: NotificationDeliveryStatus.PENDING,
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: dueAt } }],
      },
    });
    if (!claimed.count) return;

    const delivery = {
      ...loadedDelivery,
      attempts: loadedDelivery.attempts + 1,
    };
    if (delivery.fcmToken.revokedAt) {
      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: {
          failedAt: new Date(),
          lastError: 'FCM token has already been revoked',
          status: NotificationDeliveryStatus.INVALID_TOKEN,
        },
      });
      return;
    }
    if (delivery.fcmToken.userId !== delivery.notification.userId) {
      await this.markDeliveryFailed(
        deliveryId,
        'Delivery cancelled because the browser token changed account',
      );
      return;
    }

    const now = new Date();
    const session = delivery.fcmToken.session;
    if (
      !delivery.fcmToken.user?.isActive ||
      !session ||
      session.expiresAt <= now ||
      session.absoluteExpiresAt <= now
    ) {
      await this.markDeliveryFailed(
        deliveryId,
        'Delivery cancelled because the recipient session expired or account is inactive',
        { failedAt: now, clearNextAttempt: true },
      );
      return;
    }

    const canReadNotifications = await this.rbacService.hasPermission(
      delivery.notification.userId,
      'notifications',
      'read',
    );
    if (!canReadNotifications) {
      await this.markDeliveryFailed(
        deliveryId,
        'Delivery cancelled because the recipient lacks notifications/read permission',
        { failedAt: now, clearNextAttempt: true },
      );
      return;
    }

    try {
      const providerMessageId = await this.firebaseMessaging.send({
        token: delivery.fcmToken.token,
        data: {
          url: delivery.notification.url ?? '/',
          notificationId: delivery.notification.id,
        },
        notification: {
          title: delivery.notification.title,
          ...(delivery.notification.body && {
            body: Array.from(delivery.notification.body).slice(0, 500).join(''),
          }),
        },
      });

      const acceptedAt = new Date();
      await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.notificationDelivery.updateMany({
          where: { id: deliveryId, status: NotificationDeliveryStatus.PROCESSING },
          data: {
            acceptedAt,
            errorCode: null,
            lastError: null,
            providerMessageId,
            nextAttemptAt: null,
            status: NotificationDeliveryStatus.ACCEPTED,
          },
        });
        if (updated.count > 0) {
          await transaction.fcmToken.update({
            where: { id: delivery.fcmTokenId },
            data: { lastUsedAt: acceptedAt, lastSuccessAt: acceptedAt },
          });
        }
      });
    } catch (error) {
      const errorCode = this.getErrorCode(error);
      const isInvalidToken = this.isInvalidFcmTokenError(errorCode);
      const attempts = delivery.attempts;
      const failedAt = new Date();
      const retryDelayMs = 30_000 * 2 ** (attempts - 1);

      if (isInvalidToken) {
        await this.prisma.$transaction([
          this.prisma.notificationDelivery.update({
            where: { id: deliveryId },
            data: {
              failedAt,
              errorCode,
              status: NotificationDeliveryStatus.INVALID_TOKEN,
              lastError: this.getErrorMessage(error, delivery.fcmToken.token),
            },
          }),
          this.prisma.fcmToken.update({
            data: { revokedAt: failedAt },
            where: { id: delivery.fcmTokenId },
          }),
        ]);
        return;
      }

      const canRetry = attempts < MAX_DELIVERY_ATTEMPTS;
      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: {
          failedAt: canRetry ? null : failedAt,
          errorCode: errorCode ?? 'firebase/unknown',
          lastError: this.getErrorMessage(error, delivery.fcmToken.token),
          nextAttemptAt: canRetry ? new Date(failedAt.getTime() + retryDelayMs) : null,
          status: canRetry ? NotificationDeliveryStatus.PENDING : NotificationDeliveryStatus.FAILED,
        },
      });
      this.logger.warn(`Notification delivery ${deliveryId} failed (${errorCode ?? 'unknown'})`);
    }
  }

  private markDeliveryFailed(
    deliveryId: string,
    lastError: string,
    options?: { failedAt?: Date; clearNextAttempt?: boolean },
  ) {
    return this.prisma.notificationDelivery.update({
      where: { id: deliveryId },
      data: {
        failedAt: options?.failedAt ?? new Date(),
        ...(options?.clearNextAttempt && { nextAttemptAt: null }),
        lastError,
        status: NotificationDeliveryStatus.FAILED,
      },
    });
  }

  private getErrorCode(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
    return typeof error.code === 'string' ? error.code : undefined;
  }

  private getErrorMessage(error: unknown, token?: string): string {
    const message =
      error instanceof Error ? error.message : 'Firebase notification delivery failed';
    return token ? message.replaceAll(token, '[redacted]').slice(0, 1000) : message.slice(0, 1000);
  }
}
