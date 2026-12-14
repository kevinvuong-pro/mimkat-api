import request from 'supertest';
import { App } from 'supertest/types';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { AppModule } from '@/app.module';
import { PrismaService } from '@/prisma/prisma.service';
import { configureHttpPipeline } from '@/common/setup-http-app';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttpPipeline(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect((res) => {
        expect(res.body).toHaveProperty('path', '/');
        expect(res.body).toHaveProperty('timestamp');
        expect(res.body).toHaveProperty('success', true);
        expect(res.body).toHaveProperty('statusCode', 200);
        expect(res.body).toHaveProperty('data', 'Hello World!');
        expect(res.body).toHaveProperty('message', 'Data retrieved successfully');
      });
  });

  it('formats HTTP errors without exposing internal details', () => {
    return request(app.getHttpServer())
      .get('/missing-route')
      .expect(404)
      .expect((res) => {
        expect(res.body).toMatchObject({
          success: false,
          statusCode: 404,
          path: '/missing-route',
        });
        expect(res.body).not.toHaveProperty('stack');
      });
  });

  it('returns service unavailable when a health dependency fails', async () => {
    const prisma = app.get(PrismaService);
    jest.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('database unavailable'));

    await request(app.getHttpServer())
      .get('/health')
      .expect(503)
      .expect((res) => {
        expect(res.body).toMatchObject({
          success: false,
          statusCode: 503,
          message: 'Health check failed',
        });
        expect(res.body.data).toBeUndefined();
      });
  });

  it('rejects unauthenticated requests to protected routes with 401', async () => {
    await request(app.getHttpServer()).get('/users/me').expect(401);
    await request(app.getHttpServer()).get('/admin/rbac/roles').expect(401);
    await request(app.getHttpServer()).get('/chat/conversations').expect(401);
  });

  it('enforces DTO whitelist, field validation, and redacts sensitive query tokens', async () => {
    await request(app.getHttpServer())
      .post('/auth/login?token=secret-leak-test')
      .send({ password: '', email: 'not-an-email', unexpectedField: true })
      .expect(400)
      .expect((res) => {
        expect(res.body).toMatchObject({
          success: false,
          statusCode: 400,
          message: 'Validation failed',
          path: '/auth/login?token=%5BREDACTED%5D',
        });
        expect(Array.isArray(res.body.errors)).toBe(true);
      });
  });

  it('handles duplicate X-Device-Model headers on auth endpoints without 500 error', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .set('X-Device-Model', ['Device-A', 'Device-B'] as unknown as string)
      .send({ password: 'WrongPassword123', email: 'nonexistent-e2e-check@example.com' })
      .expect(401);
  });
});
