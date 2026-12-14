import type { Request, Response } from 'express';
import { ExecutionContext, BadRequestException } from '@nestjs/common';

import {
  GoogleAuthGuard,
  OAUTH_STATE_COOKIE,
  type OAuthCallbackRequest,
  verifyAndConsumeOAuthState,
} from '@/auth/guards/google-auth.guard';

describe('GoogleAuthGuard & verifyAndConsumeOAuthState', () => {
  const originalCorsOrigin = process.env.CORS_ORIGIN;

  beforeEach(() => {
    process.env.CORS_ORIGIN = 'http://localhost:3001';
  });

  afterEach(() => {
    if (originalCorsOrigin === undefined) {
      delete process.env.CORS_ORIGIN;
    } else {
      process.env.CORS_ORIGIN = originalCorsOrigin;
    }
  });

  it('accepts a valid scoped multi-tab OAuth state cookie and clears it', () => {
    const nonce = 'a'.repeat(64);
    const redirectUrl = 'http://localhost:3001/auth/callback';
    const state = Buffer.from(JSON.stringify({ nonce, redirectUrl })).toString('base64url');
    const clearCookie = jest.fn();

    const req = {
      query: { state },
      headers: {
        cookie: `${OAUTH_STATE_COOKIE}_bbbbbbbbbbbb=${'b'.repeat(64)}; ${OAUTH_STATE_COOKIE}_${nonce.slice(0, 12)}=${nonce}`,
      },
    } as unknown as Request;
    const res = { clearCookie } as unknown as Response;

    expect(verifyAndConsumeOAuthState(req, res)).toBe(redirectUrl);
    expect(clearCookie).toHaveBeenCalled();
  });

  it('rejects tampered OAuth state or disallowed redirect origin', () => {
    const nonce = 'a'.repeat(64);
    const badOriginState = Buffer.from(
      JSON.stringify({ nonce, redirectUrl: 'https://evil.example.com/callback' }),
    ).toString('base64url');
    const clearCookie = jest.fn();

    const req = {
      query: { state: badOriginState },
      headers: { cookie: `${OAUTH_STATE_COOKIE}=${nonce}` },
    } as unknown as Request;
    const res = { clearCookie } as unknown as Response;

    expect(() => verifyAndConsumeOAuthState(req, res)).toThrow(BadRequestException);
  });

  it('handles ?error=access_denied on callback without invoking Passport code exchange', async () => {
    const guard = new GoogleAuthGuard();
    const nonce = 'c'.repeat(64);
    const redirectUrl = 'http://localhost:3001/auth/callback';
    const state = Buffer.from(JSON.stringify({ nonce, redirectUrl })).toString('base64url');
    const request = {
      path: '/auth/google/callback',
      query: { state, error: 'access_denied' },
      headers: { cookie: `${OAUTH_STATE_COOKIE}_${nonce.slice(0, 12)}=${nonce}` },
    } as unknown as OAuthCallbackRequest;
    const response = { clearCookie: jest.fn() } as unknown as Response;

    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.oauthError).toBe('access_denied');
    expect(request.oauthRedirectUrl).toBe(redirectUrl);
  });
});
