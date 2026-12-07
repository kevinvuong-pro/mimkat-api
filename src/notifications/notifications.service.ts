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
import { CreateNotificationDto } from '@/notifications/dto/create-notification.dto';
import { type Prisma, NotificationDeliveryStatus } from '@/generated/prisma/client';
import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const MAX_BATCHES_PER_RUN = 20;
const MAX_DELIVERY_ATTEMPTS = 5;
const DELIVERY_BATCH_SIZE = 100;
const DELIVERY_CONCURRENCY = 10;

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private isProcessingDeliveries = false;
  private rerunDeliveriesRequested = false;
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
  }

  private async handleChatMessageSent(payload: ChatMessageSentPayload) {
    if (!this.firebaseMessaging.isConfigured()) return;

    const { conversationId, senderId, memberIds, messageId } = payload;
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

    const senderName = message.sender.fullName || message.sender.username || 'Nguoi dung';
    const preview =
      message.content.length > 200 ? message.content.slice(0, 200) + '...' : message.content;

    const now = new Date();
    const tokens = await this.prisma.fcmToken.findMany({
      where: {
        userId: { in: recipientIds },
        revokedAt: null,
        user: { isActive: true },
        session: {
          is: {
            expiresAt: { gt: now },
            absoluteExpiresAt: { gt: now },
          },
        },
      },
      select: { id: true, token: true, userId: true },
    });
    if (!tokens.length) return;

    const invalidTokenIds: string[] = [];
    await Promise.allSettled(
      tokens.map(async ({ id: tokenId, token, userId }) => {
        try {
          await this.firebaseMessaging.send({
            token,
            data: {
              type: 'chat',
              conversationId,
              url: `/messages?conversation=${conversationId}`,
            },
            notification: {
              body: preview,
              title: senderName,
            },
          });
        } catch (error) {
          const errorCode = this.getErrorCode(error);
          if (
            errorCode === 'messaging/registration-token-not-registered' ||
            errorCode === 'messaging/invalid-registration-token'
          ) {
            invalidTokenIds.push(tokenId);
          }
          this.logger.warn('Failed to send chat push notification to user ' + userId, error);
        }
      }),
    );

    if (invalidTokenIds.length) {
      await this.prisma.fcmToken
        .updateMany({
          where: { id: { in: invalidTokenIds } },
          data: { revokedAt: new Date() },
        })
        .catch(() => undefined);
    }
  }

  private async handleChatCallOffer(payload: ChatCallOfferPayload) {
    if (!this.firebaseMessaging.isConfigured()) return;

    const { conversationId, callerName, peerId } = payload;
    if (!(await this.rbacService.hasPermission(peerId, 'chat', 'call'))) return;

    const now = new Date();
    const tokens = await this.prisma.fcmToken.findMany({
      where: {
        userId: peerId,
        revokedAt: null,
        user: { isActive: true },
        session: {
          is: {
            expiresAt: { gt: now },
            absoluteExpiresAt: { gt: now },
          },
        },
      },
      select: { id: true, token: true, userId: true },
    });
    if (!tokens.length) return;

    const invalidTokenIds: string[] = [];
    const apnsExpiration = String(Math.floor(Date.now() / 1000) + 60);

    await Promise.allSettled(
      tokens.map(async ({ id: tokenId, token, userId }) => {
        try {
          await this.firebaseMessaging.send({
            token,
            data: {
              type: 'chat_call',
              conversationId,
              callerName,
              url: `/messages?conversation=${conversationId}&incomingCall=1`,
            },
            notification: {
              title: callerName,
              body: 'Incoming video call',
            },
            android: {
              priority: 'high',
              ttl: 60_000,
            },
            apns: {
              headers: {
                'apns-priority': '10',
                'apns-expiration': apnsExpiration,
              },
            },
            webpush: {
              headers: {
                TTL: '60',
                Urgency: 'high',
              },
            },
          });
        } catch (error) {
          const errorCode = this.getErrorCode(error);
          if (
            errorCode === 'messaging/registration-token-not-registered' ||
            errorCode === 'messaging/invalid-registration-token'
          ) {
            invalidTokenIds.push(tokenId);
          }
          this.logger.warn(
            'Failed to send incoming call push notification to user ' + userId,
            error,
          );
        }
      }),
    );

    if (invalidTokenIds.length) {
      await this.prisma.fcmToken
        .updateMany({
          where: { id: { in: invalidTokenIds } },
          data: { revokedAt: new Date() },
        })
        .catch(() => undefined);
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
      where: { userId, token, revokedAt: null },
    });

    return { revoked: result.count > 0 };
  }

  async listNotifications(userId: string, { page, limit, skip }: PaginationParams) {
    const where = { userId };
    const [notifications, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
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
      where: { id: notificationId, userId, readAt: null },
    });

    if (!result.count) {
      const notificationExists = await this.prisma.notification.findFirst({
        select: { id: true },
        where: { id: notificationId, userId },
      });
      if (!notificationExists) throw new NotFoundException('Notification not found');
    }

    return { id: notificationId, read: true };
  }

  async createForUsers(actorId: string, dto: CreateNotificationDto) {
    const sendToAll = Boolean(dto.sendToAll);
    const userIds = sendToAll ? [] : [...new Set(dto.userIds ?? [])];

    if (!sendToAll && !userIds.length) {
      throw new BadRequestException('At least one recipient is required');
    }

    const now = new Date();
    const tokenFilter: Prisma.FcmTokenWhereInput = {
      revokedAt: null,
      user: { isActive: true },
      session: {
        is: {
          expiresAt: { gt: now },
          absoluteExpiresAt: { gt: now },
        },
      },
      userId: sendToAll ? { not: actorId } : { in: userIds },
    };
    const tokens = await this.prisma.fcmToken.findMany({
      select: { id: true, userId: true },
      where: tokenFilter,
    });

    let recipients: { id: string }[];

    if (sendToAll) {
      recipients = await this.prisma.user.findMany({
        select: { id: true },
        where: { isActive: true, id: { not: actorId } },
      });
    } else {
      recipients = await this.prisma.user.findMany({
        select: { id: true },
        where: { id: { in: userIds }, isActive: true },
      });
      if (recipients.length !== userIds.length) {
        throw new NotFoundException('One or more active users were not found');
      }
    }

    if (!recipients.length) return { created: 0 };

    const allowedRecipientIds = new Set(
      await this.rbacService.filterUserIdsWithPermission(
        recipients.map(({ id }) => id),
        'notifications',
        'read',
      ),
    );
    recipients = recipients.filter(({ id }) => allowedRecipientIds.has(id));

    if (!recipients.length) return { created: 0 };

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
        data: recipients.map(({ id: userId }) => ({
          userId,
          actorId,
          url: dto.url,
          body: dto.body,
          type: dto.type,
          title: dto.title,
          metadata: dto.metadata,
        })),
      });
      const deliveries = notifications.flatMap(({ id: notificationId, userId }) =>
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

    // Thong bao realtime toi moi nguoi nhan (da kiem tra quyen notifications/read o tren)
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

    void this.processDueDeliveries().catch((error: unknown) => {
      this.logger.error('Failed to start notification delivery processing', error);
    });
    return { created: records.length };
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
        where: {
          attempts: { lt: MAX_DELIVERY_ATTEMPTS },
          updatedAt: { lt: staleProcessingBefore },
          status: NotificationDeliveryStatus.PROCESSING,
        },
        data: {
          nextAttemptAt: now,
          status: NotificationDeliveryStatus.PENDING,
          lastError: 'Delivery worker stopped before recording a result',
        },
      }),
      this.prisma.notificationDelivery.updateMany({
        where: {
          attempts: { gte: MAX_DELIVERY_ATTEMPTS },
          updatedAt: { lt: staleProcessingBefore },
          status: NotificationDeliveryStatus.PROCESSING,
        },
        data: {
          failedAt: now,
          status: NotificationDeliveryStatus.FAILED,
          lastError: 'Delivery worker stopped after the final attempt',
        },
      }),
    ]);

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch += 1) {
      const dueDeliveries = await this.prisma.notificationDelivery.findMany({
        select: { id: true },
        take: DELIVERY_BATCH_SIZE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        where: {
          attempts: { lt: MAX_DELIVERY_ATTEMPTS },
          status: NotificationDeliveryStatus.PENDING,
          OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
        },
      });

      for (let i = 0; i < dueDeliveries.length; i += DELIVERY_CONCURRENCY) {
        const chunk = dueDeliveries.slice(i, i + DELIVERY_CONCURRENCY);
        await Promise.allSettled(chunk.map(({ id }) => this.processDelivery(id, now)));
      }

      if (dueDeliveries.length < DELIVERY_BATCH_SIZE) break;
    }
  }

  private async processDelivery(deliveryId: string, dueAt: Date) {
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

    const delivery = await this.prisma.notificationDelivery.findUnique({
      where: { id: deliveryId },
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
    if (!delivery) return;
    if (delivery.fcmToken.revokedAt) {
      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: { status: NotificationDeliveryStatus.INVALID_TOKEN },
      });
      return;
    }
    if (delivery.fcmToken.userId !== delivery.notification.userId) {
      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: {
          failedAt: new Date(),
          status: NotificationDeliveryStatus.FAILED,
          lastError: 'Delivery cancelled because the browser token changed account',
        },
      });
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
      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: {
          failedAt: now,
          nextAttemptAt: null,
          status: NotificationDeliveryStatus.FAILED,
          lastError:
            'Delivery cancelled because the recipient session expired or account is inactive',
        },
      });
      return;
    }

    const canReadNotifications = await this.rbacService.hasPermission(
      delivery.notification.userId,
      'notifications',
      'read',
    );
    if (!canReadNotifications) {
      await this.prisma.notificationDelivery.update({
        where: { id: deliveryId },
        data: {
          failedAt: now,
          nextAttemptAt: null,
          status: NotificationDeliveryStatus.FAILED,
          lastError: 'Delivery cancelled because the recipient lacks notifications/read permission',
        },
      });
      return;
    }

    try {
      const providerMessageId = await this.firebaseMessaging.send({
        token: delivery.fcmToken.token,
        notification: {
          title: delivery.notification.title,
          ...(delivery.notification.body && {
            body: Array.from(delivery.notification.body).slice(0, 500).join(''),
          }),
        },
        data: {
          url: delivery.notification.url ?? '/',
          notificationId: delivery.notification.id,
        },
      });

      const acceptedAt = new Date();
      await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.notificationDelivery.updateMany({
          where: { id: deliveryId, status: NotificationDeliveryStatus.PROCESSING },
          data: {
            status: NotificationDeliveryStatus.ACCEPTED,
            acceptedAt,
            errorCode: null,
            lastError: null,
            providerMessageId,
            nextAttemptAt: null,
          },
        });
        if (updated.count > 0) {
          await transaction.fcmToken.update({
            where: { id: delivery.fcmTokenId },
            data: { lastSuccessAt: acceptedAt, lastUsedAt: acceptedAt },
          });
        }
      });
    } catch (error) {
      const errorCode = this.getErrorCode(error);
      const isInvalidToken = [
        'messaging/registration-token-not-registered',
        'messaging/invalid-registration-token',
      ].includes(errorCode ?? '');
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
