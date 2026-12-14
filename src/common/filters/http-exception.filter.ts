import {
  Catch,
  Logger,
  HttpStatus,
  ArgumentsHost,
  HttpException,
  ExceptionFilter,
} from '@nestjs/common';
import { Request, Response } from 'express';

import { ErrorResponse, ValidationError } from '@/common/interfaces';

type HttpExceptionResponse = { error?: string; message?: string | ValidationError[] };

const CDP_PROBE_PATHS = new Set(['/json', '/json/list', '/json/version', '/json/protocol']);
const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'code',
  'password',
  'accesstoken',
  'refreshtoken',
  'access_token',
  'refresh_token',
]);

function isCdpProbePath(url: string): boolean {
  const path = url.split('?')[0];
  return CDP_PROBE_PATHS.has(path);
}

export function sanitizeUrlForLogging(url: string): string {
  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) return url;

  const path = url.slice(0, queryIndex);
  const params = new URLSearchParams(url.slice(queryIndex + 1));
  let redacted = false;

  for (const key of params.keys()) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      params.set(key, '[REDACTED]');
      redacted = true;
    }
  }

  return redacted ? `${path}?${params.toString()}` : url;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const ctx = host.switchToHttp();

    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    let validationErrors = undefined;
    let error = 'Internal Server Error';
    let message = 'Internal server error';
    let status = HttpStatus.INTERNAL_SERVER_ERROR;

    // Handle HttpException
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        error = exception.name;
      } else if (typeof exceptionResponse === 'object') {
        const res = exceptionResponse as HttpExceptionResponse;
        error = res.error || exception.name;

        // Handle validation errors from class-validator
        if (Array.isArray(res.message)) {
          validationErrors = res.message;
          message = 'Validation failed';
        } else {
          message = res.message || exception.message;
        }
      }
    }

    const safeUrl = sanitizeUrlForLogging(request.url);
    const skipLog = status === HttpStatus.NOT_FOUND && isCdpProbePath(request.url);

    if (!skipLog) {
      const logLine = `${request.method} ${safeUrl} - ${status} - ${message}`;
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(logLine, exception instanceof Error ? exception.stack : undefined);
      } else {
        this.logger.warn(logLine);
      }
    }

    const errorResponse: ErrorResponse = {
      error,
      message,
      path: safeUrl,
      success: false,
      statusCode: status,
      timestamp: new Date().toISOString(),
    };

    if (validationErrors) errorResponse.errors = validationErrors;

    if (response.headersSent) return;

    response.status(status).json(errorResponse);
  }
}
