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

function isCdpProbePath(url: string): boolean {
  const path = url.split('?')[0];
  return CDP_PROBE_PATHS.has(path);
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
    } else if (exception instanceof Error) {
      // Keep internal exception details in logs only.
      message = 'Internal server error';
      error = 'Internal Server Error';
    }

    const skipLog = status === HttpStatus.NOT_FOUND && isCdpProbePath(request.url);

    if (!skipLog) {
      this.logger.error(
        `${request.method} ${request.url} - ${status} - ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const errorResponse: ErrorResponse = {
      error,
      message,
      success: false,
      path: request.url,
      statusCode: status,
      timestamp: new Date().toISOString(),
    };

    if (validationErrors) errorResponse.errors = validationErrors;

    response.status(status).json(errorResponse);
  }
}
