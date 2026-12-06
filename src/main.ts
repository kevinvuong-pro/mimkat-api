import helmet from 'helmet';
import compression from 'compression';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, HttpException, ValidationPipe } from '@nestjs/common';

import { AppModule } from '@/app.module';
import { HttpExceptionFilter } from '@/common/filters';
import { ResponseInterceptor } from '@/common/interceptors';

function parseTrustProxy(value?: string): boolean | number | string {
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
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
      },
      contentSecurityPolicy: process.env.NODE_ENV === 'production',
    }),
  );

  // Enable CORS for Bearer token requests.
  app.enableCors({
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
      : '*',
    methods: ['GET', 'PUT', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // Global validation pipe với whitelist để tránh mass assignment
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true, // Auto transform types
      whitelist: true, // Strip properties không có decorator
      forbidNonWhitelisted: true, // Throw error nếu có property không mong muốn
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors) => {
        const formattedErrors = errors.flatMap((error) => {
          if (!error.constraints) return [];

          return Object.entries(error.constraints).map(([key, message]) => ({
            constraint: key,
            message: message,
            value: error.value,
            field: error.property,
          }));
        });

        const exception = new HttpException(
          {
            statusCode: 400,
            error: 'Bad Request',
            message: formattedErrors,
          },
          400,
        );

        return exception;
      },
    }),
  );

  // Global exception filter - Format all error responses
  app.useGlobalFilters(new HttpExceptionFilter());

  // Global response interceptor - Format all success responses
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
