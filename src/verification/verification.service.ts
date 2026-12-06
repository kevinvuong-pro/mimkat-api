import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Logger, Injectable, BadRequestException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { MailQueueService } from '@/mail/queue/mail-queue.service';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    private prisma: PrismaService,
    private mailQueueService: MailQueueService,
  ) {}

  async verifyEmail(token: string) {
    if (typeof token !== 'string' || !token.trim()) {
      throw new BadRequestException('Invalid or expired verification token');
    }
    const tokenDigest = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const now = new Date();
    const updated = await this.prisma.user.updateMany({
      where: {
        isEmailVerified: false,
        verificationTokenDigest: tokenDigest,
        verificationTokenExpiry: { gte: now },
      },
      data: {
        isEmailVerified: true,
        verificationTokenExpiry: null,
        verificationTokenDigest: null,
      },
    });

    if (updated.count === 0) {
      throw new BadRequestException('Invalid or expired verification token');
    }
  }

  async resendVerificationEmail(email: string, frontendUrl: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, isEmailVerified: true, isActive: true },
    });

    // Return silently to prevent account / verification status enumeration
    if (!user || user.isEmailVerified || !user.isActive) return;

    // Generate new verification token
    const verificationToken = crypto.randomBytes(32).toString('hex');

    // Token expires in 48 hours
    const verificationTokenExpiry = new Date();
    verificationTokenExpiry.setHours(verificationTokenExpiry.getHours() + 48);

    // Update user with new token
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verificationTokenExpiry,
        verificationTokenDigest: crypto
          .createHash('sha256')
          .update(verificationToken)
          .digest('hex'),
      },
    });

    // Enqueue verification email (do not expose SMTP/queue errors to prevent account enumeration)
    try {
      await this.mailQueueService.enqueueVerificationEmail({
        email: normalizedEmail,
        token: verificationToken,
        frontendUrl,
      });
    } catch (error) {
      this.logger.error(
        'Failed to enqueue verification email job',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async forgotPassword(email: string, frontendUrl: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, password: true, isActive: true },
    });

    // Don't reveal if user exists or not (security best practice): return HTTP 200 silently
    if (!user || !user.password || !user.isActive) {
      return;
    }

    // Generate password reset token
    const resetToken = crypto.randomBytes(32).toString('hex');

    // Token expires in 1 hour (shorter than email verification for security)
    const resetTokenExpiry = new Date();
    resetTokenExpiry.setHours(resetTokenExpiry.getHours() + 1);

    // Update user with reset token
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetTokenExpiry: resetTokenExpiry,
        passwordResetTokenDigest: crypto.createHash('sha256').update(resetToken).digest('hex'),
      },
    });

    // Enqueue password reset email
    try {
      await this.mailQueueService.enqueuePasswordResetEmail({
        email: normalizedEmail,
        token: resetToken,
        frontendUrl,
      });
    } catch (error) {
      // Log email enqueue errors without failing the password reset flow
      this.logger.error(
        'Failed to enqueue password reset email job',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async resetPassword(token: string, newPassword: string) {
    if (typeof token !== 'string' || !token.trim()) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    const tokenDigest = crypto.createHash('sha256').update(token.trim()).digest('hex');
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
        where: {
          id: user.id,
          isActive: true,
          passwordResetTokenDigest: tokenDigest,
          passwordResetTokenExpiry: { gte: now },
        },
        data: {
          password: hashedPassword,
          passwordResetTokenExpiry: null,
          passwordResetTokenDigest: null,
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
