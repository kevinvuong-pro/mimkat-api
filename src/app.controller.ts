import { SkipThrottle } from '@nestjs/throttler';
import { Get, Controller, ServiceUnavailableException } from '@nestjs/common';

import { AppService } from '@/app.service';
import { Public } from '@/common/decorators';
import { RedisService } from '@/redis/redis.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';

interface HealthPayload {
  status: 'ok';
  dependencies: { redis: boolean; storage: boolean; database: boolean };
}

const HEALTH_CACHE_TTL_MS = 3_000;

@Controller()
export class AppController {
  private lastHealthyAt = 0;
  private cachedHealthyPayload: null | HealthPayload = null;
  private inFlightHealthProbe: null | Promise<HealthPayload> = null;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly appService: AppService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Public()
  @SkipThrottle()
  @Get('health')
  async getHealth(): Promise<HealthPayload> {
    const now = Date.now();
    if (this.cachedHealthyPayload && now - this.lastHealthyAt < HEALTH_CACHE_TTL_MS) {
      return this.cachedHealthyPayload;
    }

    if (!this.inFlightHealthProbe) {
      this.inFlightHealthProbe = this.executeHealthProbe().finally(() => {
        this.inFlightHealthProbe = null;
      });
    }

    return this.inFlightHealthProbe;
  }

  private async executeHealthProbe(): Promise<HealthPayload> {
    const checks = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.storage.healthCheck(),
      this.redis.ping(),
    ]);
    const dependencies = {
      redis: checks[2].status === 'fulfilled',
      storage: checks[1].status === 'fulfilled',
      database: checks[0].status === 'fulfilled',
    };

    if (!Object.values(dependencies).every(Boolean)) {
      this.cachedHealthyPayload = null;
      throw new ServiceUnavailableException({
        dependencies,
        message: 'Health check failed',
      });
    }

    const payload: HealthPayload = { dependencies, status: 'ok' };
    this.cachedHealthyPayload = payload;
    this.lastHealthyAt = Date.now();
    return payload;
  }
}
