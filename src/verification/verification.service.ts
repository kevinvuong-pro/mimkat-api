import * as bcrypt from 'bcrypt';
import { Logger, Injectable, BadRequestException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';
import { sha256Hex, normalizeEmail, createExpiringToken } from '@/common/utils';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    private prisma: PrismaService,
    private mailQueueService: MailQueueService,
  ) {}

  private parseTokenDigest(token: string, errorMessage: string): string {
    if (typeof token !== 'string' || !token.trim()) {
      throw new BadRequestException(errorMessage);
    }
    return sha256Hex(token.trim());
  }

  private async enqueueEmailSafely(
    action: () => Promise<void>,
    errorMessage: string,
  ): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.logger.error(errorMessage, error instanceof Error ? error.stack : String(error));
    }
  }

  async verifyEmail(token: string) {
    const tokenDigest = this.parseTokenDigest(token, 'Invalid or expired verification token');
    const now = new Date();
    const updated = await this.prisma.user.updateMany({
      data: {
        isEmailVerified: true,
        verificationTokenDigest: null,
        verificationTokenExpiry: null,
      },
      where: {
        isActive: true,
        isEmailVerified: false,
        verificationTokenDigest: tokenDigest,
        verificationTokenExpiry: { gte: now },
      },
    });

    if (updated.count === 0) {
      throw new BadRequestException('Invalid or expired verification token');
    }
  }

  async resendVerificationEmail(email: string, frontendUrl: string) {
    const normalizedEmail = normalizeEmail(email);
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, isActive: true, isEmailVerified: true },
    });

    // Return silently to prevent account / verification status enumeration
    if (!user || user.isEmailVerified || !user.isActive) return;

    const { token, digest, expiresAt } = createExpiringToken(48);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verificationTokenDigest: digest,
        verificationTokenExpiry: expiresAt,
      },
    });

    // Do not expose SMTP/queue errors to prevent account enumeration
    await this.enqueueEmailSafely(
      () =>
        this.mailQueueService.enqueueVerificationEmail({
          token,
          frontendUrl,
          email: normalizedEmail,
        }),
      'Failed to enqueue verification email job',
    );
  }

  async forgotPassword(email: string, frontendUrl: string) {
    const normalizedEmail = normalizeEmail(email);
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, isActive: true, password: true },
    });

    // Don't reveal if user exists or not (security best practice): return HTTP 200 silently
    if (!user || !user.password || !user.isActive) {
      return;
    }

    // Token expires in 1 hour (shorter than email verification for security)
    const { token, digest, expiresAt } = createExpiringToken(1);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetTokenDigest: digest,
        passwordResetTokenExpiry: expiresAt,
      },
    });

    await this.enqueueEmailSafely(
      () =>
        this.mailQueueService.enqueuePasswordResetEmail({
          token,
          frontendUrl,
          email: normalizedEmail,
        }),
      'Failed to enqueue password reset email job',
    );
  }

  async resetPassword(token: string, newPassword: string) {
    const tokenDigest = this.parseTokenDigest(token, 'Invalid or expired reset token');
    const now = new Date();
    const user = await this.prisma.user.findUnique({
      where: {
        passwordResetTokenDigest: tokenDigest,
      },
      select: {
        id: true,
        isActive: true,
        passwordResetTokenExpiry: true,
      },
    });

    if (
      !user ||
      !user.isActive ||
      !user.passwordResetTokenExpiry ||
      user.passwordResetTokenExpiry < now
    ) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    // Atomically consume reset token and invalidate all existing sessions
    const updatedCount = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.user.updateMany({
        data: {
          password: hashedPassword,
          passwordResetTokenDigest: null,
          passwordResetTokenExpiry: null,
        },
        where: {
          id: user.id,
          isActive: true,
          passwordResetTokenDigest: tokenDigest,
          passwordResetTokenExpiry: { gte: now },
        },
      });
      if (updated.count === 0) return 0;

      await transaction.session.deleteMany({ where: { userId: user.id } });
      return updated.count;
    });

    if (updatedCount === 0) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    SessionEvents.emit(SessionRevokedEvent, { userId: user.id });
  }
}
