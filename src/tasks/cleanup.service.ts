import { Cron, CronExpression } from '@nestjs/schedule';
import { Logger, Optional, Injectable } from '@nestjs/common';

import { RedisService } from '@/redis/redis.service';
import { PrismaService } from '@/prisma/prisma.service';
import { NotificationDeliveryStatus } from '@/generated/prisma/client';

const CLEANUP_LOCK_TTL_MS = 10 * 60_000;

@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private async runWithOptionalLock(lockKey: string, task: () => Promise<void>): Promise<void> {
    if (!this.redis) {
      await task();
      return;
    }
    await this.redis.withLock(lockKey, CLEANUP_LOCK_TTL_MS, task);
  }

  // Run every day at 2:00 AM
  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async cleanupUnverifiedAccounts() {
    await this.runWithOptionalLock('cron:cleanup:unverified-accounts', async () => {
      this.logger.log('Starting cleanup of unverified accounts...');

      try {
        // Calculate date 14 days ago
        const fourteenDaysAgo = new Date();
        fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);

        // Delete unverified accounts older than 14 days
        const result = await this.prisma.user.deleteMany({
          where: {
            isEmailVerified: false,
            createdAt: { lt: fourteenDaysAgo },
          },
        });

        this.logger.log(
          `Cleanup completed. Deleted ${result.count} unverified accounts older than 14 days.`,
        );
      } catch (error) {
        this.logger.error('Failed to cleanup unverified accounts', error);
      }
    });
  }

  // Run every day at 3:00 AM
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpiredTokens() {
    await this.runWithOptionalLock('cron:cleanup:expired-tokens', async () => {
      this.logger.log('Starting cleanup of expired tokens...');

      try {
        const now = new Date();
        const [verificationResult, passwordResetResult] = await Promise.all([
          this.prisma.user.updateMany({
            data: {
              verificationTokenDigest: null,
              verificationTokenExpiry: null,
            },
            where: {
              isEmailVerified: false,
              verificationTokenExpiry: { lt: now },
            },
          }),
          this.prisma.user.updateMany({
            where: {
              passwordResetTokenExpiry: { lt: now },
            },
            data: {
              passwordResetTokenDigest: null,
              passwordResetTokenExpiry: null,
            },
          }),
        ]);

        this.logger.log(
          `Cleanup completed. Cleared ${verificationResult.count} expired verification tokens and ${passwordResetResult.count} expired password reset tokens.`,
        );
      } catch (error) {
        this.logger.error('Failed to cleanup expired tokens', error);
      }
    });
  }

  // Run every hour
  @Cron(CronExpression.EVERY_HOUR)
  async cleanupExpiredSessions() {
    await this.runWithOptionalLock('cron:cleanup:expired-sessions', async () => {
      this.logger.log('Starting cleanup of expired sessions...');

      try {
        const now = new Date();

        // Delete expired sessions
        const result = await this.prisma.session.deleteMany({
          where: {
            OR: [{ expiresAt: { lt: now } }, { absoluteExpiresAt: { lt: now } }],
          },
        });

        this.logger.log(`Cleanup completed. Deleted ${result.count} expired sessions.`);
      } catch (error) {
        this.logger.error('Failed to cleanup expired sessions', error);
      }
    });
  }

  // Run every day at 4:00 AM to prune aged revoked push tokens and terminal delivery logs
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async cleanupNotificationArtifacts() {
    await this.runWithOptionalLock('cron:cleanup:notification-artifacts', async () => {
      this.logger.log('Starting cleanup of revoked FCM tokens and terminal deliveries...');

      try {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        // Delete parent FcmToken rows first (ON DELETE CASCADE removes their deliveries)
        // before pruning remaining aged terminal NotificationDelivery rows to avoid lock contention.
        const tokensResult = await this.prisma.fcmToken.deleteMany({
          where: {
            revokedAt: { lt: thirtyDaysAgo },
          },
        });
        const deliveriesResult = await this.prisma.notificationDelivery.deleteMany({
          where: {
            updatedAt: { lt: thirtyDaysAgo },
            status: {
              in: [
                NotificationDeliveryStatus.ACCEPTED,
                NotificationDeliveryStatus.FAILED,
                NotificationDeliveryStatus.INVALID_TOKEN,
              ],
            },
          },
        });

        this.logger.log(
          `Cleanup completed. Deleted ${deliveriesResult.count} terminal notification deliveries and ${tokensResult.count} revoked FCM tokens older than 30 days.`,
        );
      } catch (error) {
        this.logger.error('Failed to cleanup notification artifacts', error);
      }
    });
  }
}
