import * as crypto from 'crypto';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { Injectable, ExecutionContext, BadRequestException } from '@nestjs/common';

import { extractFrontendUrl, isAllowedFrontendUrl } from '@/common/utils';

export const OAUTH_STATE_COOKIE = 'oauth_state_nonce';

@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  override getAuthenticateOptions(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    // On callback, Passport invokes authenticate() with `code` in query — do not overwrite cookie/state
    if (request.query.code) {
      return {};
    }

    // Get redirect URL from query parameter (if provided) or extract from headers
    const redirectUrl = request.query.redirect_url || extractFrontendUrl(request);

    if (typeof redirectUrl !== 'string' || !isAllowedFrontendUrl(redirectUrl)) {
      throw new BadRequestException('Invalid OAuth redirect URL');
    }

    const nonce = crypto.randomBytes(32).toString('hex');
    response.cookie(OAUTH_STATE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/auth/google/callback',
      secure: process.env.NODE_ENV === 'production',
    });

    const state = Buffer.from(JSON.stringify({ nonce, redirectUrl })).toString('base64url');
    return { state };
  }
}
