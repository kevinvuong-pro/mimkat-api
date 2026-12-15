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
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import {
  GoogleAuthGuard,
  type OAuthCallbackRequest,
  verifyAndConsumeOAuthState,
} from '@/auth/guards/google-auth.guard';
import { LoginDto } from '@/auth/dto/login.dto';
import { AuthService } from '@/auth/auth.service';
import { LogoutDto } from '@/auth/dto/logout.dto';
import { RegisterDto } from '@/auth/dto/register.dto';
import { GoogleAuthDto } from '@/auth/dto/google-auth.dto';
import { RefreshTokenDto } from '@/auth/dto/refresh-token.dto';
import { DeviceUtil, extractFrontendUrl } from '@/common/utils';
import { Public, CurrentUser, type UserPayload } from '@/common/decorators';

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
  async logout(@CurrentUser() user: UserPayload, @Body() logoutDto?: LogoutDto) {
    await this.authService.logout(user.id, user.sessionId, logoutDto?.refreshToken);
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
  @Throttle({ default: { limit: 20, ttl: 900000 } })
  async googleAuth() {
    // This route initiates the Google OAuth flow
    // User will be redirected to Google's login page
    // GoogleAuthGuard will automatically handle state parameter
  }

  @Public()
  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 900000 } })
  async googleAuthCallback(@Req() req: OAuthCallbackRequest, @Res() res: Response) {
    const redirectUrl = req.oauthRedirectUrl ?? verifyAndConsumeOAuthState(req, res);

    if (req.oauthError) {
      const cancelledRedirect = new URL(redirectUrl);
      cancelledRedirect.hash = new URLSearchParams({ error: req.oauthError }).toString();
      res.redirect(cancelledRedirect.toString());
      return;
    }

    // After Google authentication, this callback is triggered
    const deviceInfo = DeviceUtil.extractDeviceInfo(req);

    try {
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
    } catch {
      const failedRedirect = new URL(redirectUrl);
      failedRedirect.hash = new URLSearchParams({ error: 'google_login_failed' }).toString();
      res.redirect(failedRedirect.toString());
    }
  }
}
