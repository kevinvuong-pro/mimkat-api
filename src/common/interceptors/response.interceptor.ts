import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import type { Request, Response } from 'express';
import { Injectable, CallHandler, NestInterceptor, ExecutionContext } from '@nestjs/common';

import { SuccessResponse } from '@/common/interfaces';
import { sanitizeUrlForLogging } from '@/common/filters/http-exception.filter';

@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, SuccessResponse<T>> {
  intercept(context: ExecutionContext, next: CallHandler): Observable<SuccessResponse<T>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const ctx = context.switchToHttp();

    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    return next.handle().pipe(
      map((data) => {
        // If data is already formatted (has success field), return as is
        if (data && typeof data === 'object' && 'success' in data) {
          return data;
        }

        // Transform response to standard format
        return {
          success: true,
          data: (data ?? null) as T,
          statusCode: response.statusCode,
          timestamp: new Date().toISOString(),
          path: sanitizeUrlForLogging(request.url || '/'),
          message: this.getDefaultMessage(request.method, response.statusCode),
        };
      }),
    );
  }

  private getDefaultMessage(method: string, statusCode: number): string {
    if (method === 'POST') {
      return statusCode === 201
        ? 'Resource created successfully'
        : 'Operation completed successfully';
    }

    const messages: Record<string, string> = {
      GET: 'Data retrieved successfully',
      PUT: 'Resource updated successfully',
      PATCH: 'Resource updated successfully',
      DELETE: 'Resource deleted successfully',
    };

    return messages[method] || 'Operation completed successfully';
  }
}
