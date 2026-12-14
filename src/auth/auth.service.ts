import {
  Logger,
  Injectable,
  ConflictException,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

import { LoginDto } from '@/auth/dto/login.dto';
import { RegisterDto } from '@/auth/dto/register.dto';
import { PrismaService } from '@/prisma/prisma.service';
import { GoogleAuthDto } from '@/auth/dto/google-auth.dto';
import { AUTH_CONSTANTS } from '@/auth/constants/auth.constants';
import { MailQueueService } from '@/mail/queue/mail-queue.service';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';
import { sha256Hex, DeviceInfo, normalizeEmail, createExpiringToken } from '@/common/utils';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mailQueueService: MailQueueService,
    private configService: ConfigService,
  ) {}

  private get jwtSecret(): string | undefined {
    return (this.configService.get<string>('JWT_SECRET') ?? process.env.JWT_SECRET)?.trim();
  }

  private get jwtRefreshSecret(): string | undefined {
    return (
      this.configService.get<string>('JWT_REFRESH_SECRET') ?? process.env.JWT_REFRESH_SECRET
    )?.trim();
  }

  private static readonly DUMMY_PASSWORD_HASH =
    '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6yN3Y3H/2xN5M9s3vH8K2xP1Q2R3S4T';

  private pickDeviceFields(deviceInfo?: DeviceInfo) {
    if (!deviceInfo) return {};
    return {
      ipAddress: deviceInfo.ipAddress,
      userAgent: deviceInfo.userAgent,
      deviceName: deviceInfo.deviceName,
      deviceType: deviceInfo.deviceType,
    };
  }

  private hashRefreshToken(refreshToken: string): Promise<string> {
    // Pre-hash JWT with SHA-256 (64 hex chars < bcrypt's 72-byte truncation limit)
    // so refresh token rotation compares the full token rather than only the JWT header/sub prefix.
    return bcrypt.hash(sha256Hex(refreshToken), 10);
  }

  private async revokeSession(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
    SessionEvents.emit(SessionRevokedEvent, { sessionIds: [sessionId] });
  }

  private async revokeUserSessions(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { userId } });
    SessionEvents.emit(SessionRevokedEvent, { userId });
  }

  private async generateTokens(userId: string, sessionId: string) {
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { sessionId, sub: userId, jti: crypto.randomUUID() },
        {
          secret: this.jwtSecret,
          expiresIn: this.msToJwtExpirationString(
            AUTH_CONSTANTS.ACCESS_TOKEN_EXPIRATION,
          ) as `${number}${'d' | 'h' | 'm' | 's'}`,
        },
      ),
      this.jwtService.signAsync(
        { sessionId, sub: userId, jti: crypto.randomUUID() },
        {
          secret: this.jwtRefreshSecret,
          expiresIn: this.msToJwtExpirationString(
            AUTH_CONSTANTS.REFRESH_TOKEN_EXPIRATION,
          ) as `${number}${'d' | 'h' | 'm' | 's'}`,
        },
      ),
    ]);

    return {
      accessToken,
      refreshToken,
    };
  }

  private async createSessionWithTokens(userId: string, deviceInfo?: DeviceInfo) {
    const sessionId = crypto.randomUUID();
    const tokens = await this.generateTokens(userId, sessionId);
    const hashedRefreshToken = await this.hashRefreshToken(tokens.refreshToken);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + AUTH_CONSTANTS.REFRESH_TOKEN_EXPIRATION);
    const absoluteExpiresAt = new Date(now.getTime() + AUTH_CONSTANTS.SESSION_ABSOLUTE_EXPIRATION);

    const evictedIds = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;

      const activeSessions = await tx.session.findMany({
        select: { id: true },
        orderBy: { lastUsedAt: 'asc' },
        where: {
          userId,
          expiresAt: { gte: now },
          absoluteExpiresAt: { gte: now },
        },
      });

      let deletedIds: string[] = [];
      if (activeSessions.length >= AUTH_CONSTANTS.MAX_CONCURRENT_SESSIONS) {
        deletedIds = activeSessions
          .slice(0, activeSessions.length - AUTH_CONSTANTS.MAX_CONCURRENT_SESSIONS + 1)
          .map((session) => session.id);
        await tx.session.deleteMany({ where: { id: { in: deletedIds } } });
      }

      await tx.session.create({
        data: {
          userId,
          expiresAt,
          id: sessionId,
          lastUsedAt: now,
          absoluteExpiresAt,
          refreshTokenHash: hashedRefreshToken,
          ...this.pickDeviceFields(deviceInfo),
        },
      });

      return deletedIds;
    });

    if (evictedIds.length > 0) {
      SessionEvents.emit(SessionRevokedEvent, { sessionIds: evictedIds });
    }

    return tokens;
  }

  private async resolveRefreshTokenSession(refreshToken: string): Promise<
    | { status: 'invalid' }
    | { status: 'reuse'; sessionId: string }
    | {
        status: 'valid';
        session: {
          id: string;
          userId: string;
          expiresAt: Date;
          absoluteExpiresAt: Date;
          refreshTokenHash: string;
          user: { isActive: boolean };
        };
      }
  > {
    let payload: { sub: string; sessionId: string };

    try {
      payload = await this.jwtService.verifyAsync<{ sub: string; sessionId: string }>(
        refreshToken,
        { secret: this.jwtRefreshSecret },
      );
    } catch {
      return { status: 'invalid' };
    }

    const session = await this.prisma.session.findUnique({
      where: { id: payload.sessionId },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        refreshTokenHash: true,
        absoluteExpiresAt: true,
        user: { select: { isActive: true } },
      },
    });

    if (!session || session.userId !== payload.sub || !session.user?.isActive) {
      return { status: 'invalid' };
    }

    const isMatch = await bcrypt.compare(sha256Hex(refreshToken), session.refreshTokenHash);

    if (!isMatch) {
      return { status: 'reuse', sessionId: session.id };
    }

    return { session, status: 'valid' };
  }

  private msToJwtExpirationString(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0 && hours % 24 === 0) {
      return `${days}d`;
    }
    if (hours > 0 && minutes % 60 === 0) {
      return `${hours}h`;
    }
    if (minutes > 0 && seconds % 60 === 0) {
      return `${minutes}m`;
    }
    return `${seconds}s`;
  }

  async register(registerDto: RegisterDto, frontendUrl: string) {
    const email = normalizeEmail(registerDto.email);
    const { password } = registerDto;
    const requiresEmailVerification =
      process.env.ENABLE_SIGNUP_EMAIL_VERIFICATION?.toLowerCase() !== 'false';

    // Check if email already exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) throw new ConflictException('Email already in use');

    // Hash password with bcrypt (salt rounds = 12 provides strong security without significant performance impact)
    const hashedPassword = await bcrypt.hash(password, 12);

    const verification = requiresEmailVerification ? createExpiringToken(48) : undefined;

    try {
      await this.prisma.user.create({
        select: {
          id: true,
          email: true,
          createdAt: true,
        },
        data: {
          isEmailVerified: !requiresEmailVerification,
          roles: { create: { role: { connect: { name: 'user' } } } },
          ...(verification && {
            verificationTokenDigest: verification.digest,
            verificationTokenExpiry: verification.expiresAt,
          }),
          email,
          password: hashedPassword,
        },
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictException('Email already in use');
      }
      throw error;
    }

    if (verification) {
      try {
        await this.mailQueueService.enqueueVerificationEmail({
          email,
          frontendUrl,
          token: verification.token,
        });
      } catch (error) {
        // Keep registration successful even if queue enqueue fails
        this.logger.error(
          'Failed to enqueue verification email job',
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  async login(loginDto: LoginDto, deviceInfo?: DeviceInfo) {
    const email = normalizeEmail(loginDto.email);
    const { password } = loginDto;

    // Find user by email
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        isActive: true,
        password: true,
        isEmailVerified: true,
      },
    });

    // Always run bcrypt.compare to prevent timing/account enumeration before status checks
    const isPasswordValid = await bcrypt.compare(
      password,
      user?.password ?? AuthService.DUMMY_PASSWORD_HASH,
    );

    if (!user || !user.password || !isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Check if email is verified
    if (!user.isEmailVerified) {
      throw new UnauthorizedException(
        'Please verify your email address before logging in. Check your inbox for the verification link.',
      );
    }

    // Check if user is active
    if (!user.isActive) throw new UnauthorizedException('Account has been disabled');

    // Enforce session limit and create session atomically
    return this.createSessionWithTokens(user.id, deviceInfo);
  }

  async logout(userId: string, sessionId?: string, refreshToken?: string) {
    if (refreshToken) {
      const resolved = await this.resolveRefreshTokenSession(refreshToken);

      if (resolved.status === 'valid' && resolved.session.userId === userId) {
        await this.revokeSession(resolved.session.id);
        return;
      }

      if (!sessionId) {
        throw new BadRequestException('Invalid refresh token');
      }
    }

    if (!sessionId) {
      throw new BadRequestException('Refresh token not provided');
    }

    await this.revokeSession(sessionId);
  }

  async refreshTokens(refreshToken?: string, deviceInfo?: DeviceInfo) {
    if (!refreshToken) throw new BadRequestException('Refresh token not provided');

    const now = new Date();

    const resolved = await this.resolveRefreshTokenSession(refreshToken);

    if (resolved.status === 'reuse') {
      await this.revokeSession(resolved.sessionId);
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (resolved.status !== 'valid') {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenRecord = resolved.session;

    // Check if token has expired
    if (tokenRecord.expiresAt < now) {
      await this.revokeSession(tokenRecord.id);
      throw new UnauthorizedException('Refresh token has expired');
    }

    if (tokenRecord.absoluteExpiresAt < now) {
      await this.revokeSession(tokenRecord.id);
      throw new UnauthorizedException('Session has expired');
    }

    // Generate new tokens and hash refresh token before storing
    const tokens = await this.generateTokens(tokenRecord.userId, tokenRecord.id);
    const hashedRefreshToken = await this.hashRefreshToken(tokens.refreshToken);

    // Atomically rotate refresh token (CAS on previous hash to prevent concurrent replay)
    const rotated = await this.prisma.session.updateMany({
      where: { id: tokenRecord.id, refreshTokenHash: tokenRecord.refreshTokenHash },
      data: {
        lastUsedAt: new Date(),
        refreshTokenHash: hashedRefreshToken,
        expiresAt: new Date(now.getTime() + AUTH_CONSTANTS.REFRESH_TOKEN_EXPIRATION),
        ...this.pickDeviceFields(deviceInfo),
      },
    });
    if (rotated.count !== 1) {
      await this.prisma.session.deleteMany({ where: { id: tokenRecord.id } });
      SessionEvents.emit(SessionRevokedEvent, { sessionIds: [tokenRecord.id] });
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    return tokens;
  }

  async googleLogin(googleUser: GoogleAuthDto, deviceInfo?: DeviceInfo) {
    if (!googleUser?.googleId || !googleUser?.email) {
      throw new BadRequestException('No user from Google');
    }

    const normalizedEmail = normalizeEmail(googleUser.email);
    const googleFullName = `${googleUser.firstName || ''} ${googleUser.lastName || ''}`.trim();

    // 1. Deterministic lookup by Google ID first so email changes never cause cross-account collision
    let user = await this.prisma.user.findUnique({
      where: { googleId: googleUser.googleId },
    });

    // 2. If not linked by Google ID yet, check if an account exists with the same verified email
    if (!user) {
      const existingByEmail = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
      });

      if (existingByEmail) {
        if (existingByEmail.googleId && existingByEmail.googleId !== googleUser.googleId) {
          throw new ConflictException('Email is already linked to a different Google account');
        }

        const wasUnverified = !existingByEmail.isEmailVerified;
        // Link Google account to existing user.
        // If the existing account was never email-verified, wipe its password, verification/reset
        // tokens, and sessions to prevent pre-account takeover by whoever pre-registered the email.
        try {
          user = await this.prisma.user.update({
            where: { id: existingByEmail.id },
            data: {
              isEmailVerified: true,
              googleId: googleUser.googleId,
              avatar: existingByEmail.avatar || googleUser.avatar,
              fullName: existingByEmail.fullName || googleFullName || null,
              ...(wasUnverified
                ? {
                    password: null,
                    verificationTokenDigest: null,
                    verificationTokenExpiry: null,
                    passwordResetTokenDigest: null,
                    passwordResetTokenExpiry: null,
                  }
                : {}),
            },
          });
        } catch (error) {
          if ((error as { code?: string })?.code === 'P2002') {
            user = await this.prisma.user.findUnique({
              where: { googleId: googleUser.googleId },
            });
            if (!user) {
              throw new ConflictException('Google account is already linked to another user');
            }
          } else {
            throw error;
          }
        }

        if (wasUnverified && user.id === existingByEmail.id) {
          await this.revokeUserSessions(user.id);
        }
      }
    }

    // 3. If user doesn't exist at all, create new user with Google
    if (!user) {
      try {
        user = await this.prisma.user.create({
          data: {
            password: null,
            isEmailVerified: true,
            email: normalizedEmail,
            avatar: googleUser.avatar,
            googleId: googleUser.googleId,
            fullName: googleFullName || null,
            roles: { create: { role: { connect: { name: 'user' } } } },
          },
        });
      } catch (error) {
        if ((error as { code?: string })?.code !== 'P2002') {
          throw error;
        }
        user =
          (await this.prisma.user.findUnique({ where: { googleId: googleUser.googleId } })) ??
          (await this.prisma.user.findUnique({ where: { email: normalizedEmail } }));
        if (!user) throw error;
        if (user.googleId !== googleUser.googleId) {
          throw new ConflictException('Email is already linked to a different Google account');
        }
      }
    }

    // Check if user is active
    if (!user.isActive) throw new UnauthorizedException('Account has been disabled');

    // Enforce session limit and create session atomically
    return this.createSessionWithTokens(user.id, deviceInfo);
  }
}
