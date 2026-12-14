import * as crypto from 'crypto';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { Injectable, ExecutionContext, BadRequestException } from '@nestjs/common';

import { extractFrontendUrl, isAllowedFrontendUrl } from '@/common/utils';

export const OAUTH_STATE_COOKIE = 'oauth_state_nonce';

export interface OAuthCallbackRequest extends Request {
  oauthError?: string;
  oauthRedirectUrl?: string;
}

function getOAuthCookiePath(): string {
  const callbackUrl = process.env.GOOGLE_CALLBACK_URL?.trim();
  if (callbackUrl) {
    try {
      return new URL(callbackUrl).pathname || '/auth/google/callback';
    } catch {
      // Fall back to default callback path when GOOGLE_CALLBACK_URL is relative or invalid
    }
  }
  return '/auth/google/callback';
}

function getOAuthCookieName(nonce: string): string {
  return `${OAUTH_STATE_COOKIE}_${nonce.slice(0, 12)}`;
}

function extractMatchingStateCookies(
  cookieHeader: string,
  stateNonce: string,
): {
  matched: boolean;
  cookieNames: string[];
} {
  const scopedCookieName = getOAuthCookieName(stateNonce);
  const candidateNames = new Set([OAUTH_STATE_COOKIE, scopedCookieName]);
  const matchedCookieNames: string[] = [];
  let matched = false;

  for (const rawPart of cookieHeader.split(';')) {
    const part = rawPart.trim();
    const separatorIndex = part.indexOf('=');
    if (separatorIndex <= 0) continue;

    const name = part.slice(0, separatorIndex).trim();
    if (!candidateNames.has(name)) continue;

    matchedCookieNames.push(name);
    let cookieNonce = '';
    try {
      cookieNonce = decodeURIComponent(part.slice(separatorIndex + 1));
    } catch {
      continue;
    }

    if (
      cookieNonce.length > 0 &&
      cookieNonce.length === stateNonce.length &&
      crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(stateNonce))
    ) {
      matched = true;
    }
  }

  return { matched, cookieNames: matchedCookieNames };
}

export function verifyAndConsumeOAuthState(req: Request, res: Response): string {
  const rawState = req.query.state;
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

  if (!stateNonce) {
    throw new BadRequestException('Invalid OAuth state');
  }

  const cookieHeader = req.headers.cookie || '';
  const { matched, cookieNames } = extractMatchingStateCookies(cookieHeader, stateNonce);

  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: getOAuthCookiePath(),
    secure: process.env.NODE_ENV === 'production',
  };
  for (const name of new Set([OAUTH_STATE_COOKIE, ...cookieNames])) {
    res.clearCookie(name, cookieOptions);
  }

  if (!matched) {
    throw new BadRequestException('Invalid OAuth state');
  }

  if (!isAllowedFrontendUrl(redirectUrl)) {
    throw new BadRequestException('Invalid OAuth redirect URL');
  }

  return redirectUrl;
}

@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  private isCallbackRequest(request: Request): boolean {
    const pathname = (request.path || request.url || '').split('?')[0];
    return pathname.endsWith('/google/callback');
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<OAuthCallbackRequest>();
    const response = http.getResponse<Response>();

    if (this.isCallbackRequest(request)) {
      const redirectUrl = verifyAndConsumeOAuthState(request, response);
      request.oauthRedirectUrl = redirectUrl;

      if (typeof request.query.error === 'string' && request.query.error) {
        request.oauthError = request.query.error;
        return true;
      }

      if (typeof request.query.code !== 'string' || !request.query.code) {
        request.oauthError = 'missing_code';
        return true;
      }

      try {
        return (await super.canActivate(context)) as boolean;
      } catch {
        request.oauthError = 'oauth_failed';
        return true;
      }
    }

    return (await super.canActivate(context)) as boolean;
  }

  override getAuthenticateOptions(context: ExecutionContext) {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    // On callback, verifyAndConsumeOAuthState has already validated state — do not overwrite cookie/state
    if (this.isCallbackRequest(request) || request.query.code || request.query.error) {
      return {};
    }

    // Get redirect URL from query parameter (if provided) or extract from headers
    const redirectUrl = request.query.redirect_url || extractFrontendUrl(request);

    if (typeof redirectUrl !== 'string' || !isAllowedFrontendUrl(redirectUrl)) {
      throw new BadRequestException('Invalid OAuth redirect URL');
    }

    const nonce = crypto.randomBytes(32).toString('hex');
    response.cookie(getOAuthCookieName(nonce), nonce, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: getOAuthCookiePath(),
      secure: process.env.NODE_ENV === 'production',
    });

    const state = Buffer.from(JSON.stringify({ nonce, redirectUrl })).toString('base64url');
    return { state };
  }
}
