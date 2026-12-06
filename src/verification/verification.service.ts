import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Logger, Injectable, BadRequestException } from '@nestjs/common';

import { MailService } from '@/mail/mail.service';
import { PrismaService } from '@/prisma/prisma.service';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
  ) {}

  async verifyEmail(token: string) {
    if (typeof token !== 'string' || !token.trim()) {
      throw new BadRequestException('Invalid or expired verification token');
    }
    const tokenDigest = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const user = await this.prisma.user.findUnique({
      where: {
        verificationTokenDigest: tokenDigest,
      },
    });

    if (
      !user ||
      user.isEmailVerified ||
      !user.verificationTokenExpiry ||
      user.verificationTokenExpiry < new Date()
    ) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    // Update user as verified
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        isEmailVerified: true,
        verificationTokenExpiry: null,
        verificationTokenDigest: null,
      },
    });
  }

  async resendVerificationEmail(email: string, frontendUrl: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });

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

    // Send verification email
    await this.mailService.sendVerificationEmail(normalizedEmail, verificationToken, frontendUrl);
  }

  async forgotPassword(email: string, frontendUrl: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });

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

    // Send password reset email
    try {
      await this.mailService.sendPasswordResetEmail(email, resetToken, frontendUrl);
    } catch (error) {
      // Log email sending errors without failing the password reset flow
      this.logger.error(
        'Failed to send password reset email',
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
