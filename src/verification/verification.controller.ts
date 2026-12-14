import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Get, Req, Body, Post, Query, HttpCode, Controller, HttpStatus } from '@nestjs/common';

import { Public } from '@/common/decorators';
import { extractFrontendUrl } from '@/common/utils';
import { VerifyEmailDto } from '@/verification/dto/verify-email.dto';
import { ResetPasswordDto } from '@/verification/dto/reset-password.dto';
import { VerificationService } from '@/verification/verification.service';
import { ForgotPasswordDto } from '@/verification/dto/forgot-password.dto';
import { ResendVerificationDto } from '@/verification/dto/resend-verification.dto';

@Controller('verification')
export class VerificationController {
  constructor(private readonly verificationService: VerificationService) {}

  @Public()
  @Post('email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 900000 } }) // 15 requests per 15 minutes
  async verifyEmailPost(@Body() verifyEmailDto: VerifyEmailDto) {
    return this.verificationService.verifyEmail(verifyEmailDto.token);
  }

  @Public()
  @Get('email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 900000 } }) // 15 requests per 15 minutes
  async verifyEmail(@Query() query: VerifyEmailDto) {
    return this.verificationService.verifyEmail(query.token);
  }

  @Public()
  @Post('resend')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 12, ttl: 3600000 } }) // 12 requests per 1 hour
  async resendVerification(
    @Req() req: Request,
    @Body() resendVerificationDto: ResendVerificationDto,
  ) {
    const frontendUrl = extractFrontendUrl(req);

    return this.verificationService.resendVerificationEmail(
      resendVerificationDto.email,
      frontendUrl,
    );
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  @Throttle({ default: { limit: 3, ttl: 3600000 } }) // 3 requests per 1 hour
  async forgotPassword(@Req() req: Request, @Body() forgotPasswordDto: ForgotPasswordDto) {
    const frontendUrl = extractFrontendUrl(req);

    return this.verificationService.forgotPassword(forgotPasswordDto.email, frontendUrl);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 3600000 } }) // 10 requests per 1 hour
  async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    await this.verificationService.resetPassword(resetPasswordDto.token, resetPasswordDto.password);
  }
}
