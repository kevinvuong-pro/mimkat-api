import 'dotenv/config';
import helmet from 'helmet';
import compression from 'compression';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from '@/app.module';
import { parseCorsOrigin } from '@/common/utils';
import { configureHttpPipeline } from '@/common/setup-http-app';
import { ConfigurableSocketIoAdapter } from '@/chat/socket-io.adapter';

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

  const configService = app.get(ConfigService);
  const corsOrigin = parseCorsOrigin(
    configService.get<string>('CORS_ORIGIN'),
    configService.get<string>('NODE_ENV'),
  );

  // Enable CORS for Bearer token requests & WebSockets using runtime ConfigService.
  app.enableCors({
    origin: corsOrigin,
    methods: ['GET', 'PUT', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Client-Type',
      'X-Device-Model',
      'X-Device-Mobile',
      'X-Device-Platform',
    ],
  });
  app.useWebSocketAdapter(new ConfigurableSocketIoAdapter(app, configService));

  // Global validation pipe & response interceptor (HttpExceptionFilter is registered via APP_FILTER)
  configureHttpPipeline(app);

  // Compression - Enable response compression
  app.use(
    compression({
      level: 6, // Compression level (0-9)
      threshold: 1024, // Only compress response > 1KB
    }),
  );

  // Graceful shutdown
  app.enableShutdownHooks();

  const port = Number(process.env.PORT || 3000);

  await app.listen(port, '0.0.0.0');
  logger.log(`Application is running on port ${port}`);
}

bootstrap().catch((err) => {
  const logger = new Logger('Bootstrap');
  logger.error('Failed to start application', err);
  process.exit(1);
});
