import { Observable } from 'rxjs';
import type { Request } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, CallHandler, NestInterceptor, ExecutionContext } from '@nestjs/common';

export interface RequestAuditContext {
  ipAddress: null | string;
  userAgent: null | string;
}

const requestContextStorage = new AsyncLocalStorage<RequestAuditContext>();

export function runWithRequestContext<T>(context: RequestAuditContext, fn: () => T): T {
  return requestContextStorage.run(context, fn);
}

export function getRequestContext(): undefined | RequestAuditContext {
  return requestContextStorage.getStore();
}

function extractClientIp(req: Request): null | string {
  if (typeof req.ip === 'string' && req.ip.trim()) {
    return req.ip.trim().slice(0, 100);
  }
  const forwarded = req.headers?.['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  if (firstForwarded?.trim()) {
    return firstForwarded.trim().slice(0, 100);
  }
  const remoteAddress = req.socket?.remoteAddress;
  return remoteAddress ? remoteAddress.slice(0, 100) : null;
}

function extractUserAgent(req: Request): null | string {
  const ua = req.headers?.['user-agent'];
  const raw = Array.isArray(ua) ? ua[0] : ua;
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 500) : null;
}

@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<Request>();
    const store: RequestAuditContext = {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    };

    return new Observable((subscriber) => {
      return runWithRequestContext(store, () => {
        const sub = next.handle().subscribe(subscriber);
        return () => sub.unsubscribe();
      });
    });
  }
}
