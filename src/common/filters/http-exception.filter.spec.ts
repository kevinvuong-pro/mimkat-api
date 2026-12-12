import { ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';

import { HttpExceptionFilter, sanitizeUrlForLogging } from '@/common/filters/http-exception.filter';

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('redacts sensitive query parameters from URLs', () => {
    expect(sanitizeUrlForLogging('/verification/email?token=secret-token&foo=bar')).toBe(
      '/verification/email?token=%5BREDACTED%5D&foo=bar',
    );
    expect(sanitizeUrlForLogging('/auth/callback?code=abc123')).toBe(
      '/auth/callback?code=%5BREDACTED%5D',
    );
    expect(sanitizeUrlForLogging('/users/me')).toBe('/users/me');
  });

  it('logs 4xx exceptions as warn with redacted URL and returns redacted path', () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({ method: 'GET', url: '/verification/email?token=top-secret' }),
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new HttpException('Invalid token', HttpStatus.BAD_REQUEST), host);

    expect(warnSpy).toHaveBeenCalledWith(
      'GET /verification/email?token=%5BREDACTED%5D - 400 - Invalid token',
    );
    expect(errorSpy).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        message: 'Invalid token',
        path: '/verification/email?token=%5BREDACTED%5D',
      }),
    );
  });

  it('logs 5xx exceptions as error with stack trace', () => {
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({ method: 'POST', url: '/auth/login' }),
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new Error('DB crash'), host);

    expect(errorSpy).toHaveBeenCalledWith(
      'POST /auth/login - 500 - Internal server error',
      expect.any(String),
    );
    expect(status).toHaveBeenCalledWith(500);
  });
});
