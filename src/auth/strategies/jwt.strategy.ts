import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, ExtractJwt } from 'passport-jwt';
import { Injectable, UnauthorizedException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';

interface JwtPayload {
  sub: string;
  sessionId: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private prisma: PrismaService,
    configService: ConfigService,
  ) {
    const secret = (configService.get<string>('JWT_SECRET') ?? process.env.JWT_SECRET)?.trim();
    if (!secret) {
      throw new Error('JWT_SECRET environment variable is required');
    }
    super({
      secretOrKey: secret,
      ignoreExpiration: false,
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
    });
  }

  async validate(payload: JwtPayload) {
    const session = await this.prisma.session.findUnique({
      where: { id: payload.sessionId },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        absoluteExpiresAt: true,
        user: {
          select: {
            id: true,
            isActive: true,
          },
        },
      },
    });

    const now = new Date();
    if (
      !session ||
      session.expiresAt < now ||
      session.userId !== payload.sub ||
      session.absoluteExpiresAt < now
    ) {
      throw new UnauthorizedException('Session is invalid or has been logged out');
    }

    if (!session.user) {
      throw new UnauthorizedException('User does not exist');
    }

    if (!session.user.isActive) {
      throw new UnauthorizedException('Account has been disabled');
    }

    return {
      id: session.user.id,
      sessionId: session.id,
    };
  }
}
