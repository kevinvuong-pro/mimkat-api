import {
  Get,
  Req,
  Res,
  Body,
  Post,
  HttpCode,
  UseGuards,
  Controller,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { LoginDto } from '@/auth/dto/login.dto';
import { AuthService } from '@/auth/auth.service';
import { RegisterDto } from '@/auth/dto/register.dto';
import { GoogleAuthDto } from '@/auth/dto/google-auth.dto';
import { RefreshTokenDto } from '@/auth/dto/refresh-token.dto';
import { Public, CurrentUser, type UserPayload } from '@/common/decorators';
import { GoogleAuthGuard, OAUTH_STATE_COOKIE } from '@/auth/guards/google-auth.guard';
import { DeviceUtil, extractFrontendUrl, isAllowedFrontendUrl } from '@/common/utils';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 900000 } }) // 5 requests per 15 minutes
  async register(@Body() registerDto: RegisterDto, @Req() req: Request) {
    const frontendUrl = extractFrontendUrl(req);

    return this.authService.register(registerDto, frontendUrl);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 900000 } }) // 10 requests per 15 minutes
  async login(@Req() req: Request, @Body() loginDto: LoginDto) {
    const deviceInfo = DeviceUtil.extractDeviceInfo(req);

    return this.authService.login(loginDto, deviceInfo);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: UserPayload, @Body() refreshTokenDto?: RefreshTokenDto) {
    await this.authService.logout(user.id, user.sessionId, refreshTokenDto?.refreshToken);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60000 } }) // 30 requests per minute
  async refreshTokens(@Req() req: Request, @Body() refreshTokenDto: RefreshTokenDto) {
    const deviceInfo = DeviceUtil.extractDeviceInfo(req);

    return this.authService.refreshTokens(refreshTokenDto.refreshToken, deviceInfo);
  }

  @Public()
  @Get('google')
  @UseGuards(GoogleAuthGuard)
  async googleAuth() {
    // This route initiates the Google OAuth flow
    // User will be redirected to Google's login page
    // GoogleAuthGuard will automatically handle state parameter
  }

  @Public()
  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  async googleAuthCallback(@Req() req: Request, @Res() res: Response) {
    const rawState = req.query.state;
    const cookieHeader = req.headers.cookie || '';
    const cookieMatch = cookieHeader
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${OAUTH_STATE_COOKIE}=`));
    let cookieNonce = '';
    if (cookieMatch) {
      try {
        cookieNonce = decodeURIComponent(cookieMatch.split('=')[1] ?? '');
      } catch {
        cookieNonce = '';
      }
    }

    res.clearCookie(OAUTH_STATE_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/auth/google/callback',
      secure: process.env.NODE_ENV === 'production',
    });

    let stateNonce = '';
    let redirectUrl = '';
    if (typeof rawState === 'string' && rawState) {
      try {
        const parsed = JSON.parse(Buffer.from(rawState, 'base64url').toString('utf8')) as {
          nonce?: unknown;
          redirectUrl?: unknown;
        };
        if (typeof parsed.nonce === 'string') stateNonce = parsed.nonce;
        if (typeof parsed.redirectUrl === 'string') redirectUrl = parsed.redirectUrl;
      } catch {
        throw new BadRequestException('Invalid OAuth state');
      }
    }

    const nonceMatches =
      Boolean(cookieNonce) &&
      Boolean(stateNonce) &&
      cookieNonce.length === stateNonce.length &&
      crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(stateNonce));

    if (!nonceMatches) {
      throw new BadRequestException('Invalid OAuth state');
    }

    if (!isAllowedFrontendUrl(redirectUrl)) {
      throw new BadRequestException('Invalid OAuth redirect URL');
    }

    // After Google authentication, this callback is triggered
    const deviceInfo = DeviceUtil.extractDeviceInfo(req);

    const result = await this.authService.googleLogin(
      req.user as unknown as GoogleAuthDto,
      deviceInfo,
    );

    const redirect = new URL(redirectUrl);
    redirect.hash = new URLSearchParams({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    }).toString();

    res.redirect(redirect.toString());
  }
}
