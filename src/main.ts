import helmet from 'helmet';
import compression from 'compression';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, HttpException, ValidationPipe, type ValidationError } from '@nestjs/common';

import { AppModule } from '@/app.module';
import { ResponseInterceptor } from '@/common/interceptors';

function parseTrustProxy(value?: string): number | string | boolean {
  const normalized = value?.trim();
  if (!normalized) return process.env.NODE_ENV === 'production' ? 1 : false;
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  const numeric = Number(normalized);
  if (Number.isInteger(numeric) && numeric >= 0) return numeric;
  return normalized;
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

  // Helmet - Security headers middleware
  app.use(
    helmet({
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
      },
    }),
  );

  // Enable CORS for Bearer token requests.
  app.enableCors({
    methods: ['GET', 'PUT', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Client-Type',
      'X-Device-Model',
      'X-Device-Mobile',
      'X-Device-Platform',
    ],
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      : process.env.NODE_ENV === 'production'
        ? false
        : '*',
  });

  // Global validation pipe với whitelist để tránh mass assignment
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true, // Auto transform types
      whitelist: true, // Strip properties không có decorator
      forbidNonWhitelisted: true, // Throw error nếu có property không mong muốn
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors) => {
        const flattenErrors = (
          list: ValidationError[],
          parentPath = '',
        ): { field: string; message: string; constraint: string }[] =>
          list.flatMap((error) => {
            const fieldPath = parentPath ? `${parentPath}.${error.property}` : error.property;
            const own = error.constraints
              ? Object.entries(error.constraints).map(([key, message]) => ({
                  message,
                  constraint: key,
                  field: fieldPath,
                }))
              : [];
            const nested = error.children?.length ? flattenErrors(error.children, fieldPath) : [];
            return [...own, ...nested];
          });

        const formattedErrors = flattenErrors(errors);

        return new HttpException(
          {
            statusCode: 400,
            error: 'Bad Request',
            message: formattedErrors,
          },
          400,
        );
      },
    }),
  );

  // Global response interceptor - Format all success responses
  // (HttpExceptionFilter is already registered via APP_FILTER in AppModule)
  app.useGlobalInterceptors(new ResponseInterceptor());

  // Compression - Enable response compression
  app.use(
    compression({
      level: 6, // Compression level (0-9)
      threshold: 1024, // Only compress response > 1KB
    }),
  );

  // Graceful shutdown
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);

  await app.listen(port, '0.0.0.0');
  logger.log(`Application is running on port ${port}`);
}

bootstrap().catch((err) => {
  const logger = new Logger('Bootstrap');
  logger.error('Failed to start application', err);
  process.exit(1);
});
